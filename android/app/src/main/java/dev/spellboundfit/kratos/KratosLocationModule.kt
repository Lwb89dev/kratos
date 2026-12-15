package dev.spellboundfit.kratos

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.GnssStatus
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.location.LocationRequest
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.util.concurrent.Executor
import java.util.concurrent.atomic.AtomicBoolean

/**
 * React Native bridge for 100% AOSP GPS tracking + Roadstr-style cold-start GNSS warm-up.
 *
 * Cold-start optimizations:
 * - `startWarmup()`: starts a foreground-only AOSP GNSS listener as soon as the tracker screen
 *   appears, immediately priming PSDS/XTRA orbits & NTP time, seeding the map from the best
 *   cached multi-provider fix (`isBetterCachedFix`), probing `getCurrentLocation()` in parallel,
 *   and streaming live satellite count (`GnssStatus.Callback`) + fix quality (`KratosGpsWarmup`).
 * - `stopWarmup()`: keeps the GNSS chip warm for a 5-second grace period (matching Roadstr's
 *   `STOP_GRACE_MILLIS`) so tab switches or screen transitions never force a cold re-lock.
 */
class KratosLocationModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  companion object {
    const val MODULE_NAME = "KratosLocation"
    const val EVENT_LOCATION_UPDATE = "KratosLocationUpdate"
    const val EVENT_GPS_WARMUP = "KratosGpsWarmup"
    private const val TWO_MINUTES_MS = 2 * 60 * 1000L
    private const val STOP_GRACE_MS = 5_000L
    private const val MAX_INITIAL_FIX_AGE_NANOS = 10_000_000_000L
  }

  private var listenerCount = 0
  private val mainHandler = Handler(Looper.getMainLooper())
  private val mainExecutor = Executor { runnable -> mainHandler.post(runnable) }

  // Warmup state
  private var warmupActive = false
  private var warmupListener: LocationListener? = null
  private var warmupInitialSignal: CancellationSignal? = null
  private var gnssStatusCallback: GnssStatus.Callback? = null
  private var pendingStopRunnable: Runnable? = null
  @Volatile private var satellitesInView = 0
  @Volatile private var satellitesUsed = 0
  @Volatile private var latestWarmupFix: Location? = null
  @Volatile private var latestWarmupCached = true

  override fun getName(): String = MODULE_NAME

  override fun initialize() {
    super.initialize()
    KratosLocationBus.listener = { location -> emitLocation(location) }
  }

  override fun invalidate() {
    KratosLocationBus.listener = null
    mainHandler.post { stopWarmupImmediate() }
    super.invalidate()
  }

  private fun emitLocation(location: Location) {
    if (!reactContext.hasActiveReactInstance()) return
    try {
      reactContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit(EVENT_LOCATION_UPDATE, locationToMap(location))
    } catch (_: Throwable) {
    }
  }

  private fun emitWarmupSnapshot(phase: String, fix: Location?, cached: Boolean) {
    if (!reactContext.hasActiveReactInstance()) return
    try {
      val map = Arguments.createMap().apply {
        putString("phase", phase) // "disabled" | "acquiring" | "cached" | "locked"
        putBoolean("cached", cached)
        putInt("satellitesInView", satellitesInView)
        putInt("satellitesUsed", satellitesUsed)
        if (fix != null) {
          putMap("location", locationToMap(fix))
        } else {
          putNull("location")
        }
      }
      reactContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit(EVENT_GPS_WARMUP, map)
    } catch (_: Throwable) {
    }
  }

  private fun locationToMap(location: Location): WritableMap {
    val coords = Arguments.createMap().apply {
      putDouble("latitude", location.latitude)
      putDouble("longitude", location.longitude)
      if (location.hasAltitude()) {
        putDouble("altitude", location.altitude)
      } else {
        putNull("altitude")
      }
      if (location.hasAccuracy()) {
        putDouble("accuracy", location.accuracy.toDouble())
      } else {
        putNull("accuracy")
      }
      if (location.hasSpeed()) {
        putDouble("speed", location.speed.toDouble())
      } else {
        putNull("speed")
      }
      if (location.hasBearing()) {
        putDouble("heading", location.bearing.toDouble())
      } else {
        putNull("heading")
      }
    }
    return Arguments.createMap().apply {
      putMap("coords", coords)
      putDouble("timestamp", location.time.toDouble())
      putString("provider", location.provider ?: "gps")
    }
  }

  private fun getLocationManager(): LocationManager? =
    reactContext.getSystemService(Context.LOCATION_SERVICE) as? LocationManager

  private fun hasLocationPermission(): Boolean {
    val fine = ContextCompat.checkSelfPermission(reactContext, Manifest.permission.ACCESS_FINE_LOCATION) ==
      PackageManager.PERMISSION_GRANTED
    val coarse = ContextCompat.checkSelfPermission(reactContext, Manifest.permission.ACCESS_COARSE_LOCATION) ==
      PackageManager.PERMISSION_GRANTED
    return fine || coarse
  }

  /** Roadstr's NativeLocationPolicy.isBetterCachedFix rule across all enabled providers. */
  private fun isBetterCachedFix(candidate: Location, best: Location?): Boolean {
    if (best == null) return true
    val timeDelta = candidate.time - best.time
    if (timeDelta > TWO_MINUTES_MS) return true
    if (timeDelta < -TWO_MINUTES_MS) return false
    val isNewer = timeDelta > 0
    val candAcc = if (candidate.hasAccuracy()) candidate.accuracy else 9999f
    val bestAcc = if (best.hasAccuracy()) best.accuracy else 9999f
    val accuracyDelta = (candAcc - bestAcc).toInt()
    val isLessAccurate = accuracyDelta > 0
    val isSignificantlyLessAccurate = accuracyDelta > 200
    val sameProvider = candidate.provider != null && candidate.provider == best.provider
    if (accuracyDelta < 0) return true
    if (isNewer && !isLessAccurate) return true
    return isNewer && !isSignificantlyLessAccurate && sameProvider
  }

  private fun isMockLocation(location: Location): Boolean {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      location.isMock
    } else {
      @Suppress("DEPRECATION")
      location.isFromMockProvider
    }
  }

  /**
   * Hardware-GNSS-only cached fix lookup.
   * Never queries NETWORK_PROVIDER or PASSIVE_PROVIDER (avoids Wi-Fi/cell-tower
   * network location leakage and cross-app location snooping) and rejects mock GPS fixes.
   */
  @SuppressLint("MissingPermission")
  private fun bestCachedLocation(lm: LocationManager): Location? {
    val candidate = try {
      lm.getLastKnownLocation(LocationManager.GPS_PROVIDER)
    } catch (_: SecurityException) {
      null
    } catch (_: IllegalArgumentException) {
      null
    } ?: return null
    if (isMockLocation(candidate)) return null
    return candidate
  }

  @ReactMethod
  fun addListener(eventName: String) {
    listenerCount += 1
  }

  @ReactMethod
  fun removeListeners(count: Int) {
    listenerCount = (listenerCount - count).coerceAtLeast(0)
  }

  @ReactMethod
  fun startWarmup(promise: Promise) {
    if (!hasLocationPermission()) {
      promise.resolve(false)
      return
    }
    val lm = getLocationManager()
    if (lm == null || !lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
      emitWarmupSnapshot("disabled", null, false)
      promise.resolve(false)
      return
    }

    mainHandler.post {
      pendingStopRunnable?.let { mainHandler.removeCallbacks(it) }
      pendingStopRunnable = null

      KratosGnssAssistance.prime(lm)

      if (warmupActive) {
        val phase = when {
          latestWarmupFix != null && !latestWarmupCached -> "locked"
          latestWarmupFix != null -> "cached"
          else -> "acquiring"
        }
        emitWarmupSnapshot(phase, latestWarmupFix, latestWarmupCached)
        return@post
      }

      // Immediately seed UI/map with the best multi-provider cached fix
      val cached = bestCachedLocation(lm)
      if (cached != null) {
        latestWarmupFix = cached
        latestWarmupCached = true
        emitWarmupSnapshot("cached", cached, true)
      } else {
        emitWarmupSnapshot("acquiring", null, false)
      }

      startWarmupListenersLocked(lm)
    }
    promise.resolve(true)
  }

  @SuppressLint("MissingPermission")
  private fun startWarmupListenersLocked(lm: LocationManager) {
    val listener = object : LocationListener {
      override fun onLocationChanged(location: Location) {
        if (isMockLocation(location)) return
        KratosGnssAssistance.liveFixSeen.set(true)
        cancelWarmupInitialSignal()
        latestWarmupFix = location
        latestWarmupCached = false
        emitWarmupSnapshot("locked", location, false)
      }

      @Deprecated("Deprecated in API 29")
      override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
      override fun onProviderEnabled(provider: String) {}
      override fun onProviderDisabled(provider: String) {
        emitWarmupSnapshot("disabled", null, false)
      }
    }

    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        val request = LocationRequest.Builder(1000L)
          .setQuality(LocationRequest.QUALITY_HIGH_ACCURACY)
          .setMinUpdateIntervalMillis(0L)
          .setMaxUpdateDelayMillis(0L)
          .setMinUpdateDistanceMeters(0f)
          .build()
        lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, request, mainExecutor, listener)
      } else {
        lm.requestLocationUpdates(
          LocationManager.GPS_PROVIDER,
          1000L,
          0f,
          listener,
          Looper.getMainLooper(),
        )
      }
      warmupListener = listener
      warmupActive = true

      // Parallel fresh-fix probe on API 30+ (Roadstr cold-start acceleration)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        val signal = CancellationSignal()
        warmupInitialSignal = signal
        runCatching {
          lm.getCurrentLocation(LocationManager.GPS_PROVIDER, signal, mainExecutor) { loc ->
            if (warmupInitialSignal !== signal || !warmupActive) return@getCurrentLocation
            warmupInitialSignal = null
            if (loc == null || isMockLocation(loc)) return@getCurrentLocation
            val ageNanos = SystemClock.elapsedRealtimeNanos() - loc.elapsedRealtimeNanos
            if (ageNanos in 0L..MAX_INITIAL_FIX_AGE_NANOS) {
              KratosGnssAssistance.liveFixSeen.set(true)
              latestWarmupFix = loc
              latestWarmupCached = false
              emitWarmupSnapshot("locked", loc, false)
            }
          }
        }
      }

      // Live satellite telemetry (API 24+) so user sees GNSS lock progress clearly
      val statusCb = object : GnssStatus.Callback() {
        override fun onSatelliteStatusChanged(status: GnssStatus) {
          var used = 0
          val total = status.satelliteCount
          for (i in 0 until total) {
            if (status.usedInFix(i)) used++
          }
          satellitesInView = total
          satellitesUsed = used
          val phase = when {
            latestWarmupFix != null && !latestWarmupCached -> "locked"
            latestWarmupFix != null -> "cached"
            else -> "acquiring"
          }
          emitWarmupSnapshot(phase, latestWarmupFix, latestWarmupCached)
        }
      }
      runCatching {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
          lm.registerGnssStatusCallback(mainExecutor, statusCb)
        } else {
          @Suppress("DEPRECATION")
          lm.registerGnssStatusCallback(statusCb, mainHandler)
        }
        gnssStatusCallback = statusCb
      }
    } catch (_: Exception) {
      warmupActive = false
    }
  }

  private fun cancelWarmupInitialSignal() {
    val signal = warmupInitialSignal ?: return
    warmupInitialSignal = null
    runCatching { signal.cancel() }
  }

  @ReactMethod
  fun stopWarmup(promise: Promise) {
    mainHandler.post {
      pendingStopRunnable?.let { mainHandler.removeCallbacks(it) }
      val runnable = Runnable { stopWarmupImmediate() }
      pendingStopRunnable = runnable
      mainHandler.postDelayed(runnable, STOP_GRACE_MS)
    }
    promise.resolve(true)
  }

  /**
   * Immediately stops GNSS warm-up and wipes the cached GPS fix from RAM
   * (zero grace window). Called when app backgrounds (while idle) or signs out.
   */
  @ReactMethod
  fun stopWarmupImmediately(promise: Promise) {
    mainHandler.post { stopWarmupImmediate() }
    promise.resolve(true)
  }

  private fun stopWarmupImmediate() {
    pendingStopRunnable?.let { mainHandler.removeCallbacks(it) }
    pendingStopRunnable = null
    cancelWarmupInitialSignal()
    val lm = getLocationManager()
    warmupListener?.let { listener ->
      runCatching { lm?.removeUpdates(listener) }
    }
    warmupListener = null
    gnssStatusCallback?.let { cb ->
      runCatching { lm?.unregisterGnssStatusCallback(cb) }
    }
    gnssStatusCallback = null
    warmupActive = false
    latestWarmupFix = null
    latestWarmupCached = true
    satellitesInView = 0
    satellitesUsed = 0
  }

  @ReactMethod
  fun isLocationEnabled(promise: Promise) {
    try {
      val lm = getLocationManager()
      if (lm == null) {
        promise.resolve(false)
        return
      }
      val enabled = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        lm.isLocationEnabled
      } else {
        lm.isProviderEnabled(LocationManager.GPS_PROVIDER) ||
          lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)
      }
      promise.resolve(enabled)
    } catch (e: Exception) {
      promise.reject("E_LOCATION_STATUS", e.message, e)
    }
  }

  @ReactMethod
  fun getProviderStatus(promise: Promise) {
    try {
      val lm = getLocationManager()
      val map = Arguments.createMap().apply {
        val gps = lm?.isProviderEnabled(LocationManager.GPS_PROVIDER) == true
        val network = lm?.isProviderEnabled(LocationManager.NETWORK_PROVIDER) == true
        val enabled = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
          lm?.isLocationEnabled == true
        } else {
          gps || network
        }
        putBoolean("locationServicesEnabled", enabled)
        putBoolean("gpsAvailable", gps)
        putBoolean("networkAvailable", network)
      }
      promise.resolve(map)
    } catch (e: Exception) {
      promise.reject("E_PROVIDER_STATUS", e.message, e)
    }
  }

  @ReactMethod
  fun isTracking(promise: Promise) {
    promise.resolve(KratosLocationBus.isRunning.get())
  }

  @ReactMethod
  fun startTracking(options: ReadableMap?, promise: Promise) {
    if (!hasLocationPermission()) {
      promise.reject("E_PERMISSION", "Location permission not granted")
      return
    }
    try {
      val timeIntervalMs = if (options != null && options.hasKey("timeInterval")) {
        options.getDouble("timeInterval").toLong().coerceIn(1000L, 60_000L)
      } else {
        1000L
      }
      val minDistanceM = if (options != null && options.hasKey("distanceInterval")) {
        options.getDouble("distanceInterval").toFloat().coerceIn(0f, 1000f)
      } else {
        0f
      }
      val title = if (options != null && options.hasKey("notificationTitle")) {
        options.getString("notificationTitle")?.take(80) ?: "Kratos"
      } else {
        "Kratos"
      }
      val body = if (options != null && options.hasKey("notificationBody")) {
        options.getString("notificationBody")?.take(160) ?: "Tracking workout via AOSP GPS..."
      } else {
        "Tracking workout via AOSP GPS..."
      }

      KratosLocationBus.clear()
      KratosLocationBus.listener = { location -> emitLocation(location) }

      val intent = Intent(reactContext, KratosLocationForegroundService::class.java).apply {
        action = KratosLocationForegroundService.ACTION_START
        putExtra(KratosLocationForegroundService.EXTRA_TIME_INTERVAL_MS, timeIntervalMs)
        putExtra(KratosLocationForegroundService.EXTRA_MIN_DISTANCE_M, minDistanceM)
        putExtra(KratosLocationForegroundService.EXTRA_TITLE, title)
        putExtra(KratosLocationForegroundService.EXTRA_BODY, body)
      }
      ContextCompat.startForegroundService(reactContext, intent)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("E_START_TRACKING", e.message, e)
    }
  }

  @ReactMethod
  fun updateNotification(title: String, body: String, promise: Promise) {
    try {
      if (!KratosLocationBus.isRunning.get()) {
        promise.resolve(false)
        return
      }
      val intent = Intent(reactContext, KratosLocationForegroundService::class.java).apply {
        action = KratosLocationForegroundService.ACTION_UPDATE_NOTIFICATION
        putExtra(KratosLocationForegroundService.EXTRA_TITLE, title)
        putExtra(KratosLocationForegroundService.EXTRA_BODY, body)
      }
      reactContext.startService(intent)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("E_UPDATE_NOTIFICATION", e.message, e)
    }
  }

  @ReactMethod
  fun stopTracking(promise: Promise) {
    try {
      val intent = Intent(reactContext, KratosLocationForegroundService::class.java).apply {
        action = KratosLocationForegroundService.ACTION_STOP
      }
      reactContext.startService(intent)
      KratosLocationBus.isRunning.set(false)
      KratosLocationBus.clear()
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("E_STOP_TRACKING", e.message, e)
    }
  }

  @ReactMethod
  fun drainBufferedLocations(promise: Promise) {
    try {
      val locations = KratosLocationBus.drain()
      val arr = Arguments.createArray()
      for (loc in locations) {
        arr.pushMap(locationToMap(loc))
      }
      promise.resolve(arr)
    } catch (e: Exception) {
      promise.reject("E_DRAIN_BUFFER", e.message, e)
    }
  }

  @ReactMethod
  fun getLastKnownPosition(promise: Promise) {
    if (!hasLocationPermission()) {
      promise.resolve(null)
      return
    }
    try {
      val lm = getLocationManager()
      if (lm == null) {
        promise.resolve(null)
        return
      }
      val best = bestCachedLocation(lm)
      if (best != null) {
        promise.resolve(locationToMap(best))
      } else {
        promise.resolve(null)
      }
    } catch (e: Exception) {
      promise.reject("E_LAST_KNOWN", e.message, e)
    }
  }

  @ReactMethod
  fun getCurrentPosition(timeoutMs: Double, promise: Promise) {
    if (!hasLocationPermission()) {
      promise.reject("E_PERMISSION", "Location permission not granted")
      return
    }
    val lm = getLocationManager()
    if (lm == null) {
      promise.reject("E_NO_LOCATION_MANAGER", "LocationManager unavailable")
      return
    }
    KratosGnssAssistance.prime(lm)

    val provider = if (lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
      LocationManager.GPS_PROVIDER
    } else {
      promise.reject("E_PROVIDER_DISABLED", "Hardware GPS provider is disabled")
      return
    }

    val settled = AtomicBoolean(false)

    val singleListener = object : LocationListener {
      override fun onLocationChanged(location: Location) {
        if (isMockLocation(location)) return
        if (settled.compareAndSet(false, true)) {
          try {
            lm.removeUpdates(this)
          } catch (_: SecurityException) {
          }
          promise.resolve(locationToMap(location))
        }
      }

      @Deprecated("Deprecated in API 29")
      override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
      override fun onProviderEnabled(provider: String) {}
      override fun onProviderDisabled(provider: String) {}
    }

    mainHandler.post {
      try {
        lm.requestLocationUpdates(provider, 0L, 0f, singleListener, Looper.getMainLooper())
      } catch (e: SecurityException) {
        if (settled.compareAndSet(false, true)) {
          promise.reject("E_PERMISSION", e.message, e)
        }
        return@post
      }
    }

    val clampedTimeout = timeoutMs.toLong().coerceIn(2000L, 30000L)
    mainHandler.postDelayed({
      if (settled.compareAndSet(false, true)) {
        try {
          lm.removeUpdates(singleListener)
        } catch (_: SecurityException) {
        }
        val fallback = bestCachedLocation(lm)
        if (fallback != null) {
          promise.resolve(locationToMap(fallback))
        } else {
          promise.reject("E_TIMEOUT", "GPS fix timed out after ${clampedTimeout}ms")
        }
      }
    }, clampedTimeout)
  }
}
