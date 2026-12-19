package dev.spellboundfit.kratos

import android.os.Bundle

/**
 * Strictly in-memory live workout telemetry holder shared between
 * [KratosWatchLinkModule] and [KratosWatchTelemetryProvider].
 *
 * Privacy guarantee:
 * - Never persisted to disk, never sent to Nostr.
 * - Holds ONLY live workout stats (average speed, distance, calories, elapsed time,
 *   sport, pace, elevation gain, HR) — never personal body profile metrics or GPS coordinates.
 */
data class LiveWatchWorkoutTelemetry(
  val active: Boolean = false,
  val paused: Boolean = false,
  val imperial: Boolean = false,
  val sport: Int = 0,
  val sportName: String = "",
  val durationSec: Long = 0L,
  val distanceMeters: Long = 0L,
  val avgSpeedX100: Int = 0,
  val curSpeedX100: Int = 0,
  val caloriesKcal: Int = 0,
  val elevGainM: Int = 0,
  val paceSecKm: Int = 0,
  val hrBpm: Int = 0,
) {
  fun toBundle(): Bundle = Bundle().apply {
    putBoolean("active", active)
    putBoolean("paused", paused)
    putBoolean("imperial", imperial)
    putBoolean("is_runstr", false)
    putString("source", "Kratos")
    putInt("sport", sport)
    putString("sport_name", sportName)
    putLong("duration_sec", durationSec)
    putLong("distance_m", distanceMeters)
    putInt("avg_speed_x100", avgSpeedX100)
    putInt("cur_speed_x100", curSpeedX100)
    putInt("calories_kcal", caloriesKcal)
    putInt("elev_gain_m", elevGainM)
    putInt("pace_sec_km", paceSecKm)
    putInt("hr_bpm", hrBpm)
  }
}

object KratosWatchTelemetryStore {
  @Volatile
  var enabled: Boolean = true

  @Volatile
  var current: LiveWatchWorkoutTelemetry = LiveWatchWorkoutTelemetry()

  fun update(telemetry: LiveWatchWorkoutTelemetry) {
    current = telemetry
  }

  fun clear() {
    current = LiveWatchWorkoutTelemetry()
  }
}
