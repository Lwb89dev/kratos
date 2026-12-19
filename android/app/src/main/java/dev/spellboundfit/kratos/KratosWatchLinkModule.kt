package dev.spellboundfit.kratos

import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap

/**
 * Native bridge connecting Kratos to SpellboundOS via the SpellboundFit Companion app
 * (`dev.spellboundfit`, authority `content://dev.spellboundfit.watchlink`).
 *
 * Responsibilities:
 * - Query live companion & watch connection status (installed, paired, connected, protocol version,
 *   watch battery, watch HR, and whether the Kratos watch app is active on wrist).
 * - Trigger reconnect or open SpellboundFit Companion for pairing / installing the watch app.
 * - Stream live workout telemetry (avg speed, distance, calories, elapsed time, pace, D+, HR)
 *   to the watch over SpellboundFit's encrypted BLE link — zero body-profile fields, zero Nostr.
 */
class KratosWatchLinkModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  companion object {
    const val MODULE_NAME = "KratosWatchLink"
    const val SPELLBOUNDFIT_PACKAGE = "dev.spellboundfit"
    private val COMPANION_URI: Uri = Uri.parse("content://dev.spellboundfit.watchlink")
  }

  override fun getName(): String = MODULE_NAME

  private fun isCompanionInstalled(): Boolean {
    return try {
      val pm = reactContext.packageManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        pm.getPackageInfo(SPELLBOUNDFIT_PACKAGE, PackageManager.PackageInfoFlags.of(0))
      } else {
        @Suppress("DEPRECATION")
        pm.getPackageInfo(SPELLBOUNDFIT_PACKAGE, 0)
      }
      true
    } catch (_: Exception) {
      false
    }
  }

  private fun bundleToStatusMap(installed: Boolean, b: Bundle?): WritableMap =
    Arguments.createMap().apply {
      putBoolean("installed", installed)
      putBoolean("bridgeAvailable", b != null)
      putBoolean("paired", b?.getBoolean("paired", false) ?: false)
      putBoolean("connected", b?.getBoolean("connected", false) ?: false)
      putString("state", b?.getString("state") ?: if (installed) "unknown" else "not_installed")
      putInt("protocolVersion", b?.getInt("protocol_version", 0) ?: 0)
      putInt("watchBattery", b?.getInt("watch_battery", -1) ?: -1)
      putInt("watchHeartRate", b?.getInt("watch_hr", -1) ?: -1)
      putBoolean("watchAppActive", b?.getBoolean("watch_app_active", false) ?: false)
    }

  private fun callCompanion(method: String, extras: Bundle? = null): Bundle? {
    if (!isCompanionInstalled()) return null
    return try {
      reactContext.contentResolver.call(COMPANION_URI, method, null, extras)
    } catch (_: Throwable) {
      null
    }
  }

  @ReactMethod
  fun getCompanionLinkStatus(promise: Promise) {
    try {
      val installed = isCompanionInstalled()
      val reply = if (installed) callCompanion("status") else null
      promise.resolve(bundleToStatusMap(installed, reply))
    } catch (e: Exception) {
      promise.reject("E_WATCH_LINK_STATUS", e.message, e)
    }
  }

  @ReactMethod
  fun connectWatch(promise: Promise) {
    try {
      val installed = isCompanionInstalled()
      val reply = if (installed) callCompanion("connect") else null
      promise.resolve(bundleToStatusMap(installed, reply))
    } catch (e: Exception) {
      promise.reject("E_WATCH_LINK_CONNECT", e.message, e)
    }
  }

  @ReactMethod
  fun openCompanionApp(promise: Promise) {
    try {
      val launch = reactContext.packageManager.getLaunchIntentForPackage(SPELLBOUNDFIT_PACKAGE)
      if (launch == null) {
        promise.resolve(false)
        return
      }
      launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      reactContext.startActivity(launch)
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun setWatchLinkEnabled(enabled: Boolean, promise: Promise) {
    KratosWatchTelemetryStore.enabled = enabled
    if (!enabled) {
      KratosWatchTelemetryStore.clear()
      callCompanion("clear_stats")
    }
    promise.resolve(true)
  }

  @ReactMethod
  fun pushLiveWorkoutStats(map: ReadableMap, promise: Promise) {
    try {
      if (!KratosWatchTelemetryStore.enabled) {
        promise.resolve(false)
        return
      }
      val telemetry = LiveWatchWorkoutTelemetry(
        active = map.hasKey("active") && !map.isNull("active") && map.getBoolean("active"),
        paused = map.hasKey("paused") && !map.isNull("paused") && map.getBoolean("paused"),
        imperial = map.hasKey("imperial") && !map.isNull("imperial") && map.getBoolean("imperial"),
        sport = if (map.hasKey("sport") && !map.isNull("sport")) map.getInt("sport") else 0,
        sportName = if (map.hasKey("sportName") && !map.isNull("sportName")) map.getString("sportName") ?: "" else "",
        durationSec = if (map.hasKey("durationSec") && !map.isNull("durationSec")) map.getDouble("durationSec").let { if (it.isFinite()) it.toLong().coerceAtLeast(0L) else 0L } else 0L,
        distanceMeters = if (map.hasKey("distanceMeters") && !map.isNull("distanceMeters")) map.getDouble("distanceMeters").let { if (it.isFinite()) it.toLong().coerceAtLeast(0L) else 0L } else 0L,
        avgSpeedX100 = if (map.hasKey("avgSpeedX100") && !map.isNull("avgSpeedX100")) map.getInt("avgSpeedX100").coerceAtLeast(0) else 0,
        curSpeedX100 = if (map.hasKey("curSpeedX100") && !map.isNull("curSpeedX100")) map.getInt("curSpeedX100").coerceAtLeast(0) else 0,
        caloriesKcal = if (map.hasKey("caloriesKcal") && !map.isNull("caloriesKcal")) map.getInt("caloriesKcal").coerceAtLeast(0) else 0,
        elevGainM = if (map.hasKey("elevGainM") && !map.isNull("elevGainM")) map.getInt("elevGainM").coerceAtLeast(0) else 0,
        paceSecKm = if (map.hasKey("paceSecKm") && !map.isNull("paceSecKm")) map.getInt("paceSecKm").coerceAtLeast(0) else 0,
        hrBpm = if (map.hasKey("hrBpm") && !map.isNull("hrBpm")) map.getInt("hrBpm").coerceAtLeast(0) else 0,
      )
      KratosWatchTelemetryStore.update(telemetry)
      val reply = callCompanion("push_stats", telemetry.toBundle())
      promise.resolve(reply?.getBoolean("ok", false) ?: false)
    } catch (e: Exception) {
      promise.reject("E_WATCH_PUSH_STATS", e.message, e)
    }
  }

  @ReactMethod
  fun clearLiveWorkoutStats(promise: Promise) {
    try {
      KratosWatchTelemetryStore.clear()
      callCompanion("clear_stats")
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("E_WATCH_CLEAR_STATS", e.message, e)
    }
  }
}
