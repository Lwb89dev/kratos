package dev.spellboundfit.kratos

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.RemoteInput
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.util.concurrent.atomic.AtomicInteger

/**
 * 100% AOSP bidirectional notification & SpellboundOS watch control module
 * (zero Firebase Cloud Messaging / Google Play Services).
 *
 * Engineered to interoperate natively with SpellboundFit's `WatchNotificationListener`:
 * - Non-ongoing notifications (`setOngoing(false)`) are mirrored automatically over
 *   encrypted BLE to SpellboundOS along with up to 4 interactive `Notification.Action`
 *   buttons and `RemoteInput` free-form reply actions.
 * - Re-posting with the same `(tag, id)` reuses the same `StatusBarNotification.getKey()`,
 *   causing SpellboundOS to replace the watch card cleanly in place without spam.
 * - Cancelling the notification triggers `onNotificationRemoved` -> `encodeNotifyDismiss`
 *   so stale cards disappear cleanly from the watch wrist.
 * - Tapping any button or sending a quick reply on the watch invokes
 *   `WatchNotificationListener.executeWatchAction()`, which fires our
 *   [KratosWatchActionReceiver] PendingIntent -> [KratosWatchActionBus] -> JS.
 */
class KratosNotificationModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  companion object {
    const val MODULE_NAME = "KratosNotifications"
    const val EVENT_WATCH_ACTION = "KratosWatchAction"
    const val SPELLBOUNDFIT_PACKAGE = "dev.spellboundfit"

    const val CHANNEL_WATCH_CONTROL = "kratos_workout_watch_control"
    const val CHANNEL_MILESTONES = "kratos_workout_milestones"
    const val CHANNEL_SUMMARY = "kratos_workout_summary"
    const val CHANNEL_NOSTR = "kratos_nostr_alerts"

    const val WATCH_CONTROL_TAG = "kratos_watch_control"
    const val WATCH_CONTROL_ID = 51001
    const val WATCH_TEST_TAG = "kratos_watch_test"
    const val WATCH_TEST_ID = 51099

    private const val KRATOS_VIOLET = 0xFF8B5CF6.toInt()
    private val nextNotificationId = AtomicInteger(52000)
    private val nextRequestCode = AtomicInteger(70000)
  }

  private var listenerCount = 0

  override fun getName(): String = MODULE_NAME

  override fun initialize() {
    super.initialize()
    KratosWatchActionBus.listener = { event -> emitWatchAction(event) }
  }

  override fun invalidate() {
    KratosWatchActionBus.listener = null
    super.invalidate()
  }

  @ReactMethod
  fun addListener(eventName: String) {
    listenerCount += 1
  }

  @ReactMethod
  fun removeListeners(count: Int) {
    listenerCount = (listenerCount - count).coerceAtLeast(0)
  }

  private fun eventToMap(event: WatchActionEvent): WritableMap =
    Arguments.createMap().apply {
      putString("action", event.action)
      if (event.replyText != null) putString("replyText", event.replyText) else putNull("replyText")
      if (event.workoutId != null) putString("workoutId", event.workoutId) else putNull("workoutId")
      putDouble("timestamp", event.timestampMs.toDouble())
    }

  private fun emitWatchAction(event: WatchActionEvent) {
    if (!reactContext.hasActiveReactInstance()) return
    try {
      reactContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit(EVENT_WATCH_ACTION, eventToMap(event))
    } catch (_: Throwable) {
      // JS bridge temporarily unavailable
    }
  }

  private fun ensureChannelsInternal() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val nm = reactContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

    val watchControl = NotificationChannel(
      CHANNEL_WATCH_CONTROL,
      "SpellboundOS Watch Workout Controls",
      NotificationManager.IMPORTANCE_DEFAULT,
    ).apply {
      description = "Interactive Pause, Resume, Lap, Stop, and Note controls mirrored to SpellboundOS."
      enableVibration(false)
      setSound(null, null)
    }

    val milestones = NotificationChannel(
      CHANNEL_MILESTONES,
      "Workout Splits & Milestones",
      NotificationManager.IMPORTANCE_DEFAULT,
    ).apply {
      description = "Split/lap pace, elevation, and target alerts mirrored to SpellboundOS."
    }

    val summary = NotificationChannel(
      CHANNEL_SUMMARY,
      "Workout Summaries",
      NotificationManager.IMPORTANCE_DEFAULT,
    ).apply {
      description = "Completed workout recaps with quick Publish Nostr & Note watch actions."
    }

    val nostr = NotificationChannel(
      CHANNEL_NOSTR,
      "Nostr Social & Zap Alerts",
      NotificationManager.IMPORTANCE_HIGH,
    ).apply {
      description = "Nostr zaps, likes, and replies formatted for SpellboundOS / SpellboundFx."
    }

    nm.createNotificationChannel(watchControl)
    nm.createNotificationChannel(milestones)
    nm.createNotificationChannel(summary)
    nm.createNotificationChannel(nostr)
  }

  private fun buildContentIntent(): PendingIntent? {
    val launchIntent = reactContext.packageManager.getLaunchIntentForPackage(reactContext.packageName)?.apply {
      flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
    } ?: return null
    return PendingIntent.getActivity(
      reactContext,
      0,
      launchIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }

  private fun buildActionPendingIntent(
    broadcastAction: String,
    workoutId: String? = null,
    notifTag: String? = null,
    notifId: Int = -1,
    mutableForRemoteInput: Boolean = false,
  ): PendingIntent {
    val intent = Intent(reactContext, KratosWatchActionReceiver::class.java).apply {
      action = broadcastAction
      if (workoutId != null) putExtra(KratosWatchActionReceiver.EXTRA_WORKOUT_ID, workoutId)
      if (notifTag != null) putExtra(KratosWatchActionReceiver.EXTRA_NOTIF_TAG, notifTag)
      if (notifId > 0) putExtra(KratosWatchActionReceiver.EXTRA_NOTIF_ID, notifId)
    }
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or
      if (mutableForRemoteInput && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        PendingIntent.FLAG_MUTABLE
      } else {
        PendingIntent.FLAG_IMMUTABLE
      }
    return PendingIntent.getBroadcast(
      reactContext,
      nextRequestCode.getAndIncrement(),
      intent,
      flags,
    )
  }

  private fun buildReplyAction(
    title: String,
    hint: String,
    broadcastAction: String,
    workoutId: String? = null,
    notifTag: String? = null,
    notifId: Int = -1,
  ): NotificationCompat.Action {
    val remoteInput = RemoteInput.Builder(KratosWatchActionReceiver.KEY_REMOTE_REPLY)
      .setLabel(hint)
      .setAllowFreeFormInput(true)
      .build()
    val pi = buildActionPendingIntent(
      broadcastAction = broadcastAction,
      workoutId = workoutId,
      notifTag = notifTag,
      notifId = notifId,
      mutableForRemoteInput = true,
    )
    return NotificationCompat.Action.Builder(R.drawable.notification_icon, title, pi)
      .addRemoteInput(remoteInput)
      .setAllowGeneratedReplies(true)
      .build()
  }

  private fun baseBuilder(channelId: String, title: String, body: String, category: String): NotificationCompat.Builder {
    val builder = NotificationCompat.Builder(reactContext, channelId)
      .setSmallIcon(R.drawable.notification_icon)
      .setColor(KRATOS_VIOLET)
      .setContentTitle(title)
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
      .setAutoCancel(true)
      .setOngoing(false) // Required so SpellboundFit WatchNotificationListener forwards to watch
      .setCategory(category)
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
      .setPriority(
        if (channelId == CHANNEL_NOSTR) NotificationCompat.PRIORITY_HIGH
        else NotificationCompat.PRIORITY_DEFAULT,
      )
      .setWhen(System.currentTimeMillis())

    buildContentIntent()?.let { builder.setContentIntent(it) }
    return builder
  }

  private fun notifySafely(tag: String?, id: Int, builder: NotificationCompat.Builder) {
    val nm = NotificationManagerCompat.from(reactContext)
    if (nm.areNotificationsEnabled()) {
      if (!tag.isNullOrBlank()) {
        nm.notify(tag, id, builder.build())
      } else {
        nm.notify(id, builder.build())
      }
    }
  }

  @ReactMethod
  fun ensureChannels(promise: Promise) {
    try {
      ensureChannelsInternal()
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("E_CHANNELS", e.message, e)
    }
  }

  @ReactMethod
  fun areNotificationsEnabled(promise: Promise) {
    try {
      promise.resolve(NotificationManagerCompat.from(reactContext).areNotificationsEnabled())
    } catch (e: Exception) {
      promise.reject("E_NOTIF_STATUS", e.message, e)
    }
  }

  @ReactMethod
  fun isSpellboundFitInstalled(promise: Promise) {
    try {
      val pm = reactContext.packageManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        pm.getPackageInfo(SPELLBOUNDFIT_PACKAGE, PackageManager.PackageInfoFlags.of(0))
      } else {
        @Suppress("DEPRECATION")
        pm.getPackageInfo(SPELLBOUNDFIT_PACKAGE, 0)
      }
      promise.resolve(true)
    } catch (_: PackageManager.NameNotFoundException) {
      promise.resolve(false)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  /**
   * Posts or updates in-place the interactive SpellboundOS Watch Workout Control Card.
   * Actions mirrored to SpellboundOS (max 4 supported by WatchNotificationListener):
   *   0: Pause / Resume
   *   1: Lap
   *   2: Stop
   *   3: Note (RemoteInput free-form reply)
   */
  @ReactMethod
  fun postWatchControlCard(title: String, body: String, isPaused: Boolean, promise: Promise) {
    try {
      ensureChannelsInternal()
      val builder = baseBuilder(
        CHANNEL_WATCH_CONTROL,
        title,
        body,
        NotificationCompat.CATEGORY_STATUS,
      )
        .setAutoCancel(false)
        .setOnlyAlertOnce(true)

      val toggleAction = if (isPaused) {
        NotificationCompat.Action.Builder(
          R.drawable.notification_icon,
          "Resume",
          buildActionPendingIntent(
            KratosWatchActionReceiver.ACTION_WATCH_RESUME,
            notifTag = WATCH_CONTROL_TAG,
            notifId = WATCH_CONTROL_ID,
          ),
        ).build()
      } else {
        NotificationCompat.Action.Builder(
          R.drawable.notification_icon,
          "Pause",
          buildActionPendingIntent(
            KratosWatchActionReceiver.ACTION_WATCH_PAUSE,
            notifTag = WATCH_CONTROL_TAG,
            notifId = WATCH_CONTROL_ID,
          ),
        ).build()
      }

      val lapAction = NotificationCompat.Action.Builder(
        R.drawable.notification_icon,
        "Lap",
        buildActionPendingIntent(
          KratosWatchActionReceiver.ACTION_WATCH_LAP,
          notifTag = WATCH_CONTROL_TAG,
          notifId = WATCH_CONTROL_ID,
        ),
      ).build()

      val stopAction = NotificationCompat.Action.Builder(
        R.drawable.notification_icon,
        "Stop",
        buildActionPendingIntent(
          KratosWatchActionReceiver.ACTION_WATCH_STOP,
          notifTag = WATCH_CONTROL_TAG,
          notifId = WATCH_CONTROL_ID,
        ),
      ).build()

      val noteAction = buildReplyAction(
        title = "Note",
        hint = "Add workout note",
        broadcastAction = KratosWatchActionReceiver.ACTION_WATCH_NOTE,
        notifTag = WATCH_CONTROL_TAG,
        notifId = WATCH_CONTROL_ID,
      )

      builder
        .addAction(toggleAction)
        .addAction(lapAction)
        .addAction(stopAction)
        .addAction(noteAction)

      notifySafely(WATCH_CONTROL_TAG, WATCH_CONTROL_ID, builder)
      promise.resolve(WATCH_CONTROL_ID)
    } catch (e: Exception) {
      promise.reject("E_WATCH_CONTROL", e.message, e)
    }
  }

  @ReactMethod
  fun clearWatchControlCard(promise: Promise) {
    try {
      NotificationManagerCompat.from(reactContext).cancel(WATCH_CONTROL_TAG, WATCH_CONTROL_ID)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("E_CLEAR_CONTROL", e.message, e)
    }
  }

  @ReactMethod
  fun postMilestoneNotification(title: String, body: String, tag: String?, promise: Promise) {
    try {
      ensureChannelsInternal()
      val id = nextNotificationId.getAndIncrement()
      val builder = baseBuilder(CHANNEL_MILESTONES, title, body, NotificationCompat.CATEGORY_STATUS)
        .addAction(
          NotificationCompat.Action.Builder(
            R.drawable.notification_icon,
            "Pause",
            buildActionPendingIntent(KratosWatchActionReceiver.ACTION_WATCH_PAUSE),
          ).build()
        )
        .addAction(
          NotificationCompat.Action.Builder(
            R.drawable.notification_icon,
            "Lap",
            buildActionPendingIntent(KratosWatchActionReceiver.ACTION_WATCH_LAP),
          ).build()
        )
        .addAction(
          NotificationCompat.Action.Builder(
            R.drawable.notification_icon,
            "Stop",
            buildActionPendingIntent(KratosWatchActionReceiver.ACTION_WATCH_STOP),
          ).build()
        )

      notifySafely(tag, id, builder)
      promise.resolve(id)
    } catch (e: Exception) {
      promise.reject("E_POST_MILESTONE", e.message, e)
    }
  }

  @ReactMethod
  fun postWorkoutSummaryNotification(title: String, body: String, workoutId: String?, promise: Promise) {
    try {
      ensureChannelsInternal()
      val id = nextNotificationId.getAndIncrement()
      val tag = "workout_summary"
      val builder = baseBuilder(CHANNEL_SUMMARY, title, body, NotificationCompat.CATEGORY_STATUS)
        .addAction(
          NotificationCompat.Action.Builder(
            R.drawable.notification_icon,
            "Publish Nostr",
            buildActionPendingIntent(
              KratosWatchActionReceiver.ACTION_WATCH_PUBLISH_NOSTR,
              workoutId = workoutId,
              notifTag = tag,
              notifId = id,
            ),
          ).build()
        )
        .addAction(
          NotificationCompat.Action.Builder(
            R.drawable.notification_icon,
            "Keep Local",
            buildActionPendingIntent(
              KratosWatchActionReceiver.ACTION_WATCH_KEEP_LOCAL,
              workoutId = workoutId,
              notifTag = tag,
              notifId = id,
            ),
          ).build()
        )
        .addAction(
          buildReplyAction(
            title = "Add Note",
            hint = "Workout note",
            broadcastAction = KratosWatchActionReceiver.ACTION_WATCH_NOTE,
            workoutId = workoutId,
            notifTag = tag,
            notifId = id,
          )
        )

      notifySafely(tag, id, builder)
      promise.resolve(id)
    } catch (e: Exception) {
      promise.reject("E_POST_SUMMARY", e.message, e)
    }
  }

  @ReactMethod
  fun postWatchTestPing(promise: Promise) {
    try {
      ensureChannelsInternal()
      val builder = baseBuilder(
        CHANNEL_MILESTONES,
        "Kratos ↔ SpellboundOS",
        "Watch link ready. Tap Confirm or Reply from your wrist to verify two-way actions.",
        NotificationCompat.CATEGORY_STATUS,
      )
        .addAction(
          NotificationCompat.Action.Builder(
            R.drawable.notification_icon,
            "Confirm",
            buildActionPendingIntent(
              KratosWatchActionReceiver.ACTION_WATCH_TEST_ACK,
              notifTag = WATCH_TEST_TAG,
              notifId = WATCH_TEST_ID,
            ),
          ).build()
        )
        .addAction(
          buildReplyAction(
            title = "Reply",
            hint = "Reply from watch",
            broadcastAction = KratosWatchActionReceiver.ACTION_WATCH_TEST_REPLY,
            notifTag = WATCH_TEST_TAG,
            notifId = WATCH_TEST_ID,
          )
        )

      notifySafely(WATCH_TEST_TAG, WATCH_TEST_ID, builder)
      promise.resolve(WATCH_TEST_ID)
    } catch (e: Exception) {
      promise.reject("E_WATCH_TEST", e.message, e)
    }
  }

  @ReactMethod
  fun postNostrInteractionNotification(title: String, body: String, tag: String?, promise: Promise) {
    try {
      ensureChannelsInternal()
      val id = nextNotificationId.getAndIncrement()
      val builder = baseBuilder(CHANNEL_NOSTR, title, body, NotificationCompat.CATEGORY_SOCIAL)
      notifySafely(tag, id, builder)
      promise.resolve(id)
    } catch (e: Exception) {
      promise.reject("E_POST_NOSTR", e.message, e)
    }
  }

  @ReactMethod
  fun drainWatchActions(promise: Promise) {
    try {
      val events = KratosWatchActionBus.drain()
      val arr = Arguments.createArray()
      for (ev in events) {
        arr.pushMap(eventToMap(ev))
      }
      promise.resolve(arr)
    } catch (e: Exception) {
      promise.reject("E_DRAIN_WATCH_ACTIONS", e.message, e)
    }
  }

  @ReactMethod
  fun cancelNotification(tag: String?, id: Int, promise: Promise) {
    try {
      val nm = NotificationManagerCompat.from(reactContext)
      if (!tag.isNullOrBlank()) {
        nm.cancel(tag, id)
      } else {
        nm.cancel(id)
      }
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("E_CANCEL", e.message, e)
    }
  }

  @ReactMethod
  fun cancelAllNotifications(promise: Promise) {
    try {
      NotificationManagerCompat.from(reactContext).cancelAll()
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("E_CANCEL_ALL", e.message, e)
    }
  }
}
