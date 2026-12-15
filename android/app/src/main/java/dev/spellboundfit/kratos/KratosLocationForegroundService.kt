package dev.spellboundfit.kratos

import android.Manifest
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
import android.os.Build
import android.os.Bundle
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Thread-safe bridge between [KratosLocationForegroundService] and [KratosLocationModule].
 * Buffers locations when JS is paused/backgrounded so zero distance is lost.
 */
object KratosLocationBus {
  private const val MAX_BUFFER_SIZE = 2000

  val isRunning = AtomicBoolean(false)
  private val buffer = ConcurrentLinkedQueue<Location>()

  @Volatile
  var listener: ((Location) -> Unit)? = null

  fun publish(location: Location) {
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
 * 100% AOSP ForegroundService using [android.location.LocationManager] directly.
 * Zero Google Play Services (`com.google.android.gms`) dependencies.
 *
 * Notification design for SpellboundFit / SpellboundOS compatibility:
 * The foreground service notification is explicitly marked `setOngoing(true)` and
 * `setOnlyAlertOnce(true)` on a low-importance channel (`kratos_tracking_active`).
 * SpellboundFit's `WatchNotificationListener` skips ongoing notifications so live
 * timer/distance updates stay on the phone without flooding SpellboundOS.
 * Discrete split/milestone and summary alerts are posted separately as non-ongoing
 * notifications by [KratosNotificationModule] so SpellboundFit forwards them cleanly.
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

    private const val DEFAULT_TIME_INTERVAL_MS = 2000L
    private const val DEFAULT_MIN_DISTANCE_M = 2.0f
    private const val WAKELOCK_TIMEOUT_MS = 12L * 60L * 60L * 1000L // 12h cap for ultras/rides
  }

  private var locationManager: LocationManager? = null
  private var wakeLock: PowerManager.WakeLock? = null
  private var currentTitle: String = "Kratos"
  private var currentBody: String = "Tracking workout via AOSP GPS..."
  private var listening = false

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

  private fun startLocationUpdates(minTimeMs: Long, minDistanceM: Float) {
    val lm = locationManager ?: return
    if (!hasLocationPermission()) {
      Log.e(TAG, "Cannot start AOSP GPS updates: missing location permission")
      return
    }
    if (listening) {
      try {
        lm.removeUpdates(this)
      } catch (_: SecurityException) {
      }
      listening = false
    }

    var registeredAny = false

    // Primary: pure hardware GNSS via AOSP GPS_PROVIDER (zero Play Services)
    try {
      if (lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
        lm.requestLocationUpdates(
          LocationManager.GPS_PROVIDER,
          minTimeMs,
          minDistanceM,
          this,
          Looper.getMainLooper(),
        )
        registeredAny = true
        Log.i(TAG, "Subscribed to AOSP GPS_PROVIDER (${minTimeMs}ms, ${minDistanceM}m)")
      }
    } catch (e: SecurityException) {
      Log.e(TAG, "SecurityException subscribing to GPS_PROVIDER", e)
    } catch (e: IllegalArgumentException) {
      Log.w(TAG, "GPS_PROVIDER unavailable on device", e)
    }

    // Secondary fallback only if hardware GPS is disabled: AOSP FUSED_PROVIDER (API 31+) or NETWORK_PROVIDER
    if (!registeredAny) {
      val fallbackProvider = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        LocationManager.FUSED_PROVIDER
      } else {
        LocationManager.NETWORK_PROVIDER
      }
      try {
        if (lm.allProviders.contains(fallbackProvider)) {
          lm.requestLocationUpdates(
            fallbackProvider,
            minTimeMs,
            minDistanceM,
            this,
            Looper.getMainLooper(),
          )
          registeredAny = true
          Log.i(TAG, "Subscribed to fallback AOSP provider: $fallbackProvider")
        }
      } catch (e: Exception) {
        Log.e(TAG, "Failed to subscribe to fallback provider $fallbackProvider", e)
      }
    }

    listening = registeredAny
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
      Log.w(TAG, "Could not acquire partial wakelock", e)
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
    KratosLocationBus.publish(location)
  }

  override fun onLocationChanged(locations: MutableList<Location>) {
    for (loc in locations) {
      KratosLocationBus.publish(loc)
    }
  }

  @Deprecated("Deprecated in Android API 29")
  override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}

  override fun onProviderEnabled(provider: String) {
    Log.i(TAG, "Location provider enabled: $provider")
  }

  override fun onProviderDisabled(provider: String) {
    Log.w(TAG, "Location provider disabled: $provider")
  }

  override fun onDestroy() {
    stopTrackingInternal()
    super.onDestroy()
  }
}
