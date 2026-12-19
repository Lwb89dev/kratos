package dev.spellboundfit.kratos

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.net.Uri
import android.os.Bundle

/**
 * Local-only ContentProvider queried by SpellboundFit Companion (`dev.spellboundfit`)
 * while the Kratos / RUNSTR watch app is open on SpellboundOS.
 *
 * Security boundary:
 * - Strictly verifies `callingPackage == "dev.spellboundfit"`.
 * - Answers `"stats"` only when live watch streaming is enabled in Kratos.
 * - Routes `"cmd"` (1=pause, 2=resume, 3=lap, 4=stop) onto [KratosWatchActionBus].
 * - Never exposes personal body-profile metrics, GPS coordinates, or Nostr keys.
 */
class KratosWatchTelemetryProvider : ContentProvider() {
  companion object {
    const val AUTHORITY = "dev.spellboundfit.kratos.watchstats"
    private const val ALLOWED_COMPANION_PACKAGE = "dev.spellboundfit"
  }

  override fun onCreate(): Boolean = true

  private fun isCompanionCaller(): Boolean {
    val caller = callingPackage
    return caller == ALLOWED_COMPANION_PACKAGE || caller == context?.packageName
  }

  override fun call(method: String, arg: String?, extras: Bundle?): Bundle? {
    if (!isCompanionCaller()) return null

    return when (method) {
      "stats" -> {
        if (!KratosWatchTelemetryStore.enabled) {
          LiveWatchWorkoutTelemetry(active = false).toBundle()
        } else {
          KratosWatchTelemetryStore.current.toBundle()
        }
      }
      "cmd" -> {
        val cmd = extras?.getInt("cmd", 0) ?: 0
        val mapped = when (cmd) {
          1 -> "pause"
          2 -> "resume"
          3 -> "lap"
          4 -> "stop"
          else -> null
        }
        val ok = mapped != null && KratosWatchTelemetryStore.enabled && KratosWatchTelemetryStore.current.active
        if (ok) {
          KratosWatchActionBus.dispatch(WatchActionEvent(action = mapped!!))
        }
        Bundle().apply { putBoolean("ok", ok) }
      }
      else -> null
    }
  }

  override fun query(
    uri: Uri,
    projection: Array<out String>?,
    selection: String?,
    selectionArgs: Array<out String>?,
    sortOrder: String?,
  ): Cursor? = null

  override fun getType(uri: Uri): String? = null
  override fun insert(uri: Uri, values: ContentValues?): Uri? = null
  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0
  override fun update(
    uri: Uri,
    values: ContentValues?,
    selection: String?,
    selectionArgs: Array<out String>?,
  ): Int = 0
}
