package dev.spellboundfit.kratos

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.location.LocationRequest
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.Executor
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

/**
 * Pure-AOSP GNSS cold-start assistance helper ported from Roadstr's AndroidLocationManagerSource.
 *
 * Prompts the platform GNSS HAL to refresh PSDS/XTRA predicted orbits and NTP time
 * via `LocationManager.sendExtraCommand` on a daemon thread with rate-limited cooldowns.
 * Uses only whatever `/etc/gps.conf` or ROM proxy (e.g. GrapheneOS PSDS proxy) is configured —
 * zero Google Play Services dependency.
 */
object KratosGnssAssistance {
  private const val NEVER_PRIMED = Long.MIN_VALUE
  private const val PRIME_COOLDOWN_COLD_MS = 30_000L
  private const val PRIME_COOLDOWN_AFTER_FIX_MS = 30 * 60_000L
  private val lastPrimeAttemptMs = AtomicLong(NEVER_PRIMED)
  val liveFixSeen = AtomicBoolean(false)

  private val executor = Executors.newSingleThreadExecutor { runnable ->
    Thread(runnable, "kratos-gnss-assist").apply { isDaemon = true }
  }

  fun prime(locationManager: LocationManager?) {
    val lm = locationManager ?: return
    val now = SystemClock.elapsedRealtime()
    val cooldown = if (liveFixSeen.get()) PRIME_COOLDOWN_AFTER_FIX_MS else PRIME_COOLDOWN_COLD_MS
    val prev = lastPrimeAttemptMs.get()
    if (prev != NEVER_PRIMED && now - prev < cooldown) return
    if (!lastPrimeAttemptMs.compareAndSet(prev, now)) return

    executor.execute {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        val psdsOk = sendSafe(lm, "force_psds_injection")
        if (!psdsOk) {
          sendSafe(lm, "force_xtra_injection")
        }
        sendSafe(lm, "force_time_injection")
      } else {
        sendSafe(lm, "force_xtra_injection")
        sendSafe(lm, "force_time_injection")
      }
    }
  }

  private fun sendSafe(lm: LocationManager, cmd: String): Boolean =
    runCatching { lm.sendExtraCommand(LocationManager.GPS_PROVIDER, cmd, null) }.getOrDefault(false)
}

/**
 * Thread-safe bridge between [KratosLocationForegroundService] and [KratosLocationModule].
 * Buffers locations when JS is paused/backgrounded so zero distance or route geometry is lost.
 */
object KratosLocationBus {
  private const val MAX_BUFFER_SIZE = 4000

  val isRunning = AtomicBoolean(false)
  private val buffer = ConcurrentLinkedQueue<Location>()

  @Volatile
  var listener: ((Location) -> Unit)? = null

  fun publish(location: Location) {
    KratosGnssAssistance.liveFixSeen.set(true)
    val activeListener = listener
    if (activeListener != null) {
      try {
        activeListener.invoke(location)
        return
      } catch (_: Throwable) {
        // Fall through to buffer if JS bridge is temporarily detached
      }
    }
    if (buffer.size >= MAX_BUFFER_SIZE) {
      buffer.poll()
    }
    buffer.offer(Location(location))
  }

  fun drain(): List<Location> {
    val out = ArrayList<Location>()
    while (true) {
      val next = buffer.poll() ?: break
      out.add(next)
    }
    return out
  }

  fun clear() {
    buffer.clear()
  }
}

/**
 * 100% AOSP ForegroundService using [android.location.LocationManager] directly,
 * incorporating Roadstr's cold-start GNSS optimizations:
 * - Zero Google Play Services (`com.google.android.gms`) dependencies
 * - PSDS/XTRA + time injection assistance priming on daemon thread
 * - API 31+ explicit `LocationRequest.QUALITY_HIGH_ACCURACY` with zero batching delay
 * - Parallel `getCurrentLocation` initial fresh-fix probe on API 30+
 * - Silent ongoing notification on `kratos_tracking_active` (ignored by SpellboundFit watch mirror)
 */
class KratosLocationForegroundService : Service(), LocationListener {

  companion object {
    private const val TAG = "KratosLocationSvc"
    const val CHANNEL_ID_TRACKING = "kratos_tracking_active"
    const val NOTIFICATION_ID = 41001

    const val ACTION_START = "dev.spellboundfit.kratos.action.START_TRACKING"
    const val ACTION_STOP = "dev.spellboundfit.kratos.action.STOP_TRACKING"
    const val ACTION_UPDATE_NOTIFICATION = "dev.spellboundfit.kratos.action.UPDATE_NOTIFICATION"

    const val EXTRA_TIME_INTERVAL_MS = "time_interval_ms"
    const val EXTRA_MIN_DISTANCE_M = "min_distance_m"
    const val EXTRA_TITLE = "notification_title"
    const val EXTRA_BODY = "notification_body"

    private const val DEFAULT_TIME_INTERVAL_MS = 1000L
    private const val DEFAULT_MIN_DISTANCE_M = 0f
    private const val MAX_INITIAL_FIX_AGE_NANOS = 10_000_000_000L
    private const val WAKELOCK_TIMEOUT_MS = 12L * 60L * 60L * 1000L
  }

  private var locationManager: LocationManager? = null
  private var wakeLock: PowerManager.WakeLock? = null
  private var currentTitle: String = "Kratos"
  private var currentBody: String = "Tracking workout via AOSP GPS..."
  private var listening = false
  private var initialFixSignal: CancellationSignal? = null
  private val mainHandler = Handler(Looper.getMainLooper())
  private val mainExecutor = Executor { runnable -> mainHandler.post(runnable) }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    locationManager = getSystemService(Context.LOCATION_SERVICE) as? LocationManager
    ensureTrackingChannel()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_STOP -> {
        stopTrackingInternal()
        stopSelf()
        return START_NOT_STICKY
      }
      ACTION_UPDATE_NOTIFICATION -> {
        val title = intent.getStringExtra(EXTRA_TITLE)
        val body = intent.getStringExtra(EXTRA_BODY)
        if (!title.isNullOrBlank()) currentTitle = title
        if (!body.isNullOrBlank()) currentBody = body
        if (KratosLocationBus.isRunning.get()) {
          val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
          nm.notify(NOTIFICATION_ID, buildOngoingNotification(currentTitle, currentBody))
        }
        return START_STICKY
      }
      else -> {
        val timeIntervalMs = intent?.getLongExtra(EXTRA_TIME_INTERVAL_MS, DEFAULT_TIME_INTERVAL_MS)
          ?: DEFAULT_TIME_INTERVAL_MS
        val minDistanceM = intent?.getFloatExtra(EXTRA_MIN_DISTANCE_M, DEFAULT_MIN_DISTANCE_M)
          ?: DEFAULT_MIN_DISTANCE_M
        currentTitle = intent?.getStringExtra(EXTRA_TITLE)?.takeIf { it.isNotBlank() }
          ?: "Kratos"
        currentBody = intent?.getStringExtra(EXTRA_BODY)?.takeIf { it.isNotBlank() }
          ?: "Tracking workout via AOSP GPS..."

        startForegroundSafely(buildOngoingNotification(currentTitle, currentBody))
        acquireWakeLock()
        startLocationUpdates(timeIntervalMs.coerceAtLeast(1000L), minDistanceM.coerceAtLeast(0f))
        KratosLocationBus.isRunning.set(true)
        return START_STICKY
      }
    }
  }

  private fun startForegroundSafely(notification: Notification) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      ServiceCompat.startForeground(
        this,
        NOTIFICATION_ID,
        notification,
        ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION,
      )
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  private fun ensureTrackingChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (nm.getNotificationChannel(CHANNEL_ID_TRACKING) == null) {
        val channel = NotificationChannel(
          CHANNEL_ID_TRACKING,
          "Active Workout Tracking",
          NotificationManager.IMPORTANCE_LOW,
        ).apply {
          description = "Ongoing GPS tracking status (local phone indicator; does not buzz SpellboundOS)."
          setShowBadge(false)
          enableVibration(false)
          setSound(null, null)
        }
        nm.createNotificationChannel(channel)
      }
    }
  }

  private fun buildOngoingNotification(title: String, body: String): Notification {
    val launchIntent = packageManager.getLaunchIntentForPackage(packageName)?.apply {
      flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    val pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    val pendingIntent = launchIntent?.let {
      PendingIntent.getActivity(this, 0, it, pendingFlags)
    }

    return NotificationCompat.Builder(this, CHANNEL_ID_TRACKING)
      .setContentTitle(title)
      .setContentText(body)
      .setSmallIcon(R.drawable.notification_icon)
      .setColor(0xFF8B5CF6.toInt())
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setSilent(true)
      .setCategory(NotificationCompat.CATEGORY_WORKOUT)
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .apply {
        if (pendingIntent != null) setContentIntent(pendingIntent)
      }
      .build()
  }

  private fun hasLocationPermission(): Boolean {
    val fine = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) ==
      PackageManager.PERMISSION_GRANTED
    val coarse = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) ==
      PackageManager.PERMISSION_GRANTED
    return fine || coarse
  }

  private fun isMockLocation(location: Location): Boolean {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      location.isMock
    } else {
      @Suppress("DEPRECATION")
      location.isFromMockProvider
    }
  }

  private fun debugLogI(msg: String) {
    if (BuildConfig.DEBUG) Log.i(TAG, msg)
  }

  private fun debugLogW(msg: String, tr: Throwable? = null) {
    if (BuildConfig.DEBUG) {
      if (tr != null) Log.w(TAG, msg, tr) else Log.w(TAG, msg)
    }
  }

  private fun debugLogE(msg: String, tr: Throwable? = null) {
    if (BuildConfig.DEBUG) {
      if (tr != null) Log.e(TAG, msg, tr) else Log.e(TAG, msg)
    }
  }

  @SuppressLint("MissingPermission")
  private fun startLocationUpdates(minTimeMs: Long, minDistanceM: Float) {
    val lm = locationManager ?: return
    if (!hasLocationPermission()) {
      debugLogE("Cannot start AOSP GPS updates: missing location permission")
      return
    }
    if (listening) {
      cancelInitialFixRequest()
      try {
        lm.removeUpdates(this)
      } catch (_: SecurityException) {
      }
      listening = false
    }

    // Prime PSDS/XTRA orbits & NTP time non-blockingly for faster cold GNSS lock
    KratosGnssAssistance.prime(lm)

    var registeredAny = false

    // Strict hardware GNSS only via AOSP GPS_PROVIDER (zero NETWORK_PROVIDER / FUSED_PROVIDER
    // Wi-Fi or cell-tower location reporting)
    try {
      if (lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          val request = LocationRequest.Builder(minTimeMs)
            .setQuality(LocationRequest.QUALITY_HIGH_ACCURACY)
            .setMinUpdateIntervalMillis(0L)
            .setMaxUpdateDelayMillis(0L)
            .setMinUpdateDistanceMeters(minDistanceM)
            .build()
          lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, request, mainExecutor, this)
        } else {
          lm.requestLocationUpdates(
            LocationManager.GPS_PROVIDER,
            minTimeMs,
            minDistanceM,
            this,
            Looper.getMainLooper(),
          )
        }
        registeredAny = true
        requestInitialFreshFix(lm)
        debugLogI("Subscribed to hardware AOSP GPS_PROVIDER (${minTimeMs}ms, ${minDistanceM}m)")
      }
    } catch (e: SecurityException) {
      debugLogE("SecurityException subscribing to GPS_PROVIDER", e)
    } catch (e: IllegalArgumentException) {
      debugLogW("GPS_PROVIDER unavailable on device", e)
    }

    listening = registeredAny
  }

  @SuppressLint("MissingPermission")
  private fun requestInitialFreshFix(lm: LocationManager) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return
    cancelInitialFixRequest()
    val signal = CancellationSignal()
    initialFixSignal = signal
    runCatching {
      lm.getCurrentLocation(LocationManager.GPS_PROVIDER, signal, mainExecutor) { loc ->
        if (initialFixSignal !== signal || !listening) return@getCurrentLocation
        initialFixSignal = null
        if (loc == null || isMockLocation(loc)) return@getCurrentLocation
        val ageNanos = SystemClock.elapsedRealtimeNanos() - loc.elapsedRealtimeNanos
        if (ageNanos in 0L..MAX_INITIAL_FIX_AGE_NANOS) {
          KratosLocationBus.publish(loc)
        }
      }
    }
  }

  private fun cancelInitialFixRequest() {
    val signal = initialFixSignal ?: return
    initialFixSignal = null
    runCatching { signal.cancel() }
  }

  private fun acquireWakeLock() {
    try {
      if (wakeLock?.isHeld == true) return
      val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
      wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "kratos:aosp_location_tracking").apply {
        setReferenceCounted(false)
        acquire(WAKELOCK_TIMEOUT_MS)
      }
    } catch (e: Exception) {
      debugLogW("Could not acquire partial wakelock", e)
    }
  }

  private fun releaseWakeLock() {
    try {
      if (wakeLock?.isHeld == true) {
        wakeLock?.release()
      }
    } catch (_: Throwable) {
    } finally {
      wakeLock = null
    }
  }

  private fun stopTrackingInternal() {
    KratosLocationBus.isRunning.set(false)
    KratosLocationBus.clear()
    cancelInitialFixRequest()
    try {
      if (listening) {
        locationManager?.removeUpdates(this)
      }
    } catch (_: SecurityException) {
    }
    listening = false
    releaseWakeLock()
    try {
      ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    } catch (_: Throwable) {
    }
  }

  override fun onLocationChanged(location: Location) {
    if (isMockLocation(location)) return
    cancelInitialFixRequest()
    KratosLocationBus.publish(location)
  }

  override fun onLocationChanged(locations: MutableList<Location>) {
    cancelInitialFixRequest()
    for (loc in locations) {
      if (!isMockLocation(loc)) {
        KratosLocationBus.publish(loc)
      }
    }
  }

  @Deprecated("Deprecated in Android API 29")
  override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}

  override fun onProviderEnabled(provider: String) {
    debugLogI("Location provider enabled: $provider")
  }

  override fun onProviderDisabled(provider: String) {
    debugLogW("Location provider disabled: $provider")
  }

  override fun onDestroy() {
    stopTrackingInternal()
    super.onDestroy()
  }
}
