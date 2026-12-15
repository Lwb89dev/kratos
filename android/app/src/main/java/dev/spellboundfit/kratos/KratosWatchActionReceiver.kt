package dev.spellboundfit.kratos

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.RemoteInput
import java.util.concurrent.ConcurrentLinkedQueue

/**
 * Payload received when the wearer interacts with a Kratos notification
 * directly from SpellboundOS (via SpellboundFit's WatchNotificationListener.executeWatchAction)
 * or from the Android notification shade.
 */
data class WatchActionEvent(
  val action: String,
  val replyText: String? = null,
  val workoutId: String? = null,
  val timestampMs: Long = System.currentTimeMillis(),
)

/**
 * Thread-safe event bus bridging [KratosWatchActionReceiver] -> [KratosNotificationModule].
 * Buffers actions when JS is temporarily detached so no watch tap is ever dropped.
 */
object KratosWatchActionBus {
  private const val MAX_QUEUE = 64
  private val queue = ConcurrentLinkedQueue<WatchActionEvent>()

  @Volatile
  var listener: ((WatchActionEvent) -> Unit)? = null

  fun dispatch(event: WatchActionEvent) {
    val active = listener
    if (active != null) {
      try {
        active.invoke(event)
        return
      } catch (_: Throwable) {
        // Fall back to queue if JS bridge isn't ready
      }
    }
    if (queue.size >= MAX_QUEUE) {
      queue.poll()
    }
    queue.offer(event)
  }

  fun drain(): List<WatchActionEvent> {
    val items = ArrayList<WatchActionEvent>()
    while (true) {
      val next = queue.poll() ?: break
      items.add(next)
    }
    return items
  }
}

/**
 * Receives PendingIntent broadcasts triggered by SpellboundOS watch action buttons
 * (`WatchNotificationListener.executeWatchAction`) and Android notification actions.
 *
 * Non-exported (`android:exported="false"`): only PendingIntents minted by Kratos
 * (and invoked by the Android system / authorized NotificationListenerService) can trigger it.
 */
class KratosWatchActionReceiver : BroadcastReceiver() {

  companion object {
    private const val TAG = "KratosWatchAction"

    const val ACTION_WATCH_PAUSE = "dev.spellboundfit.kratos.watch.PAUSE"
    const val ACTION_WATCH_RESUME = "dev.spellboundfit.kratos.watch.RESUME"
    const val ACTION_WATCH_LAP = "dev.spellboundfit.kratos.watch.LAP"
    const val ACTION_WATCH_STOP = "dev.spellboundfit.kratos.watch.STOP"
    const val ACTION_WATCH_NOTE = "dev.spellboundfit.kratos.watch.NOTE"
    const val ACTION_WATCH_PUBLISH_NOSTR = "dev.spellboundfit.kratos.watch.PUBLISH_NOSTR"
    const val ACTION_WATCH_KEEP_LOCAL = "dev.spellboundfit.kratos.watch.KEEP_LOCAL"
    const val ACTION_WATCH_TEST_ACK = "dev.spellboundfit.kratos.watch.TEST_ACK"
    const val ACTION_WATCH_TEST_REPLY = "dev.spellboundfit.kratos.watch.TEST_REPLY"

    const val EXTRA_WORKOUT_ID = "workout_id"
    const val EXTRA_NOTIF_ID = "notif_id"
    const val EXTRA_NOTIF_TAG = "notif_tag"
    const val KEY_REMOTE_REPLY = "kratos_watch_reply"
    private const val MAX_REPLY_CHARS = 280
    private const val MIN_ACTION_INTERVAL_MS = 300L
    private val SAFE_WORKOUT_ID = Regex("^[A-Za-z0-9._:-]{1,96}$")
    private val CONTROL_AND_BIDI = Regex("[\\x00-\\x1F\\x7F\\u202A-\\u202E\\u2066-\\u2069]")
    private val lastActionTimes = java.util.concurrent.ConcurrentHashMap<String, Long>()
  }

  override fun onReceive(context: Context, intent: Intent?) {
    val rawAction = intent?.action ?: return
    val rawWorkoutId = intent.getStringExtra(EXTRA_WORKOUT_ID)
    val workoutId = rawWorkoutId?.takeIf { SAFE_WORKOUT_ID.matches(it) }
    val notifId = intent.getIntExtra(EXTRA_NOTIF_ID, -1)
    val notifTag = intent.getStringExtra(EXTRA_NOTIF_TAG)?.take(64)

    val remoteResults = RemoteInput.getResultsFromIntent(intent)
    val replyText = remoteResults
      ?.getCharSequence(KEY_REMOTE_REPLY)
      ?.toString()
      ?.replace(CONTROL_AND_BIDI, "")
      ?.trim()
      ?.take(MAX_REPLY_CHARS)
      ?.takeIf { it.isNotEmpty() }

    val mappedAction = when (rawAction) {
      ACTION_WATCH_PAUSE -> "pause"
      ACTION_WATCH_RESUME -> "resume"
      ACTION_WATCH_LAP -> "lap"
      ACTION_WATCH_STOP -> "stop"
      ACTION_WATCH_NOTE -> "note"
      ACTION_WATCH_PUBLISH_NOSTR -> "publish_nostr"
      ACTION_WATCH_KEEP_LOCAL -> "keep_local"
      ACTION_WATCH_TEST_ACK -> "test_ack"
      ACTION_WATCH_TEST_REPLY -> "test_reply"
      else -> return
    }

    // Anti-flood debounce per action
    val now = android.os.SystemClock.elapsedRealtime()
    val prev = lastActionTimes.put(mappedAction, now)
    if (prev != null && now - prev < MIN_ACTION_INTERVAL_MS) {
      return
    }

    if (BuildConfig.DEBUG) {
      Log.i(TAG, "Watch action received: $mappedAction")
    }

    // Dismiss one-shot summary/test notifications once acted upon so watch clears them
    if (notifId > 0 && mappedAction in setOf("keep_local", "publish_nostr", "test_ack", "test_reply")) {
      try {
        val nm = NotificationManagerCompat.from(context)
        if (!notifTag.isNullOrBlank()) {
          nm.cancel(notifTag, notifId)
        } else {
          nm.cancel(notifId)
        }
      } catch (_: Throwable) {
      }
    }

    KratosWatchActionBus.dispatch(
      WatchActionEvent(
        action = mappedAction,
        replyText = replyText,
        workoutId = workoutId,
      )
    )
  }
}
