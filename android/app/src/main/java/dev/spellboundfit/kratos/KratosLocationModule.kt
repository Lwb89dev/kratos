package dev.spellboundfit.kratos

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.util.concurrent.atomic.AtomicBoolean

/**
 * React Native bridge for 100% AOSP GPS tracking (replaces `expo-location` & `expo-task-manager`).
 * Uses only [android.location.LocationManager] and [KratosLocationForegroundService].
 */
class KratosLocationModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  companion object {
    const val MODULE_NAME = "KratosLocation"
    const val EVENT_LOCATION_UPDATE = "KratosLocationUpdate"
  }

  private var listenerCount = 0

  override fun getName(): String = MODULE_NAME

  override fun initialize() {
    super.initialize()
    KratosLocationBus.listener = { location -> emitLocation(location) }
  }

  override fun invalidate() {
    KratosLocationBus.listener = null
    super.invalidate()
  }

  private fun emitLocation(location: Location) {
    if (!reactContext.hasActiveReactInstance()) return
    try {
      reactContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit(EVENT_LOCATION_UPDATE, locationToMap(location))
    } catch (_: Throwable) {
      // JS bridge temporarily unavailable; bus will buffer next points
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

  @ReactMethod
  fun addListener(eventName: String) {
    listenerCount += 1
  }

  @ReactMethod
  fun removeListeners(count: Int) {
    listenerCount = (listenerCount - count).coerceAtLeast(0)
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
        options.getDouble("timeInterval").toLong()
      } else {
        2000L
      }
      val minDistanceM = if (options != null && options.hasKey("distanceInterval")) {
        options.getDouble("distanceInterval").toFloat()
      } else {
        2.0f
      }
      val title = if (options != null && options.hasKey("notificationTitle")) {
        options.getString("notificationTitle")
      } else {
        "Kratos"
      }
      val body = if (options != null && options.hasKey("notificationBody")) {
        options.getString("notificationBody")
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
      var best: Location? = null
      for (provider in listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)) {
        try {
          val candidate = lm.getLastKnownLocation(provider)
          if (candidate != null && (best == null || candidate.time > best.time)) {
            best = candidate
          }
        } catch (_: SecurityException) {
        }
      }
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
    val provider = when {
      lm.isProviderEnabled(LocationManager.GPS_PROVIDER) -> LocationManager.GPS_PROVIDER
      lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER) -> LocationManager.NETWORK_PROVIDER
      else -> {
        promise.reject("E_PROVIDER_DISABLED", "Location services are disabled")
        return
      }
    }

    val settled = AtomicBoolean(false)
    val mainHandler = Handler(Looper.getMainLooper())

    val singleListener = object : LocationListener {
      override fun onLocationChanged(location: Location) {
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
        // Fallback to last known location if fresh fix timed out
        val fallback = try {
          lm.getLastKnownLocation(provider)
        } catch (_: SecurityException) {
          null
        }
        if (fallback != null) {
          promise.resolve(locationToMap(fallback))
        } else {
          promise.reject("E_TIMEOUT", "GPS fix timed out after ${clampedTimeout}ms")
        }
      }
    }, clampedTimeout)
  }
}
