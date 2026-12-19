/**
 * SpellboundNotificationService - Native AOSP bidirectional notifications for SpellboundFit / SpellboundOS
 *
 * Replaces `expo-notifications` (and Firebase Cloud Messaging) with pure Android
 * `NotificationCompat` channels engineered for SpellboundFit's `WatchNotificationListener`:
 * - Ongoing GPS status stays on `kratos_tracking_active` (ignored by watch to prevent spam).
 * - Interactive Watch Control Card (`kratos_workout_watch_control`, non-ongoing, stable tag/id)
 *   mirrors Pause/Resume, Lap, Stop, and Note (RemoteInput) buttons to SpellboundOS and updates
 *   cleanly in-place without flooding the watch.
 * - Completed workout summaries attach Publish Nostr, Keep Local, and Add Note watch actions.
 * - Watch taps & quick replies execute `WatchNotificationListener.executeWatchAction()`,
 *   which triggers `KratosWatchActionReceiver` -> `KratosWatchAction` JS events here.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  NativeEventEmitter,
  NativeModules,
  PermissionsAndroid,
  Platform,
} from 'react-native';

const WATCH_ALERTS_ENABLED_KEY = '@kratos:spellbound_watch_alerts_enabled';
const EVENT_WATCH_ACTION = 'KratosWatchAction';

export type WatchActionType =
  | 'pause'
  | 'resume'
  | 'lap'
  | 'stop'
  | 'note'
  | 'publish_nostr'
  | 'keep_local'
  | 'test_ack'
  | 'test_reply';

export interface WatchActionPayload {
  action: WatchActionType;
  replyText?: string | null;
  workoutId?: string | null;
  timestamp: number;
}

interface NativeKratosNotificationModule {
  ensureChannels(): Promise<boolean>;
  areNotificationsEnabled(): Promise<boolean>;
  isSpellboundFitInstalled(): Promise<boolean>;
  postWatchControlCard(title: string, body: string, isPaused: boolean): Promise<number>;
  clearWatchControlCard(): Promise<boolean>;
  postMilestoneNotification(title: string, body: string, tag?: string | null): Promise<number>;
  postWorkoutSummaryNotification(
    title: string,
    body: string,
    workoutId?: string | null
  ): Promise<number>;
  postWatchTestPing(): Promise<number>;
  postNostrInteractionNotification(title: string, body: string, tag?: string | null): Promise<number>;
  drainWatchActions(): Promise<WatchActionPayload[]>;
  cancelNotification(tag: string | null, id: number): Promise<boolean>;
  cancelAllNotifications(): Promise<boolean>;
  addListener?(eventName: string): void;
  removeListeners?(count: number): void;
}

const NativeKratosNotifications: NativeKratosNotificationModule | undefined =
  NativeModules.KratosNotifications;

export interface WatchControlCardPayload {
  activityLabel: string;
  distanceText: string;
  durationText: string;
  primaryMetricText: string;
  avgSpeedText?: string;
  caloriesKcal?: number;
  isPaused: boolean;
  elevationGainMeters?: number;
}

export interface SplitMilestoneAlert {
  activityLabel: string;
  splitNumber: number;
  splitDistanceLabel: string;
  primaryMetricText: string;
  elevationGainMeters?: number;
}

export interface WorkoutSummaryAlert {
  activityLabel: string;
  distanceText: string;
  durationText: string;
  primaryMetricText: string;
  elevationGainMeters?: number;
  workoutId?: string;
}

class SpellboundNotificationService {
  private alertsEnabledCache: boolean | null = null;
  private emitter: NativeEventEmitter | null = null;

  private getEmitter(): NativeEventEmitter | null {
    if (Platform.OS !== 'android' || !NativeKratosNotifications) return null;
    if (!this.emitter) {
      this.emitter = new NativeEventEmitter(NativeKratosNotifications as any);
    }
    return this.emitter;
  }

  async ensureReady(): Promise<void> {
    if (Platform.OS !== 'android' || !NativeKratosNotifications) return;
    try {
      await NativeKratosNotifications.ensureChannels();
    } catch (error) {
      console.warn('[SpellboundNotifications] Failed to create channels:', error);
    }
  }

  async getNotificationPermissionStatus(): Promise<'granted' | 'denied'> {
    if (Platform.OS !== 'android') return 'denied';
    const apiLevel = typeof Platform.Version === 'number' ? Platform.Version : 0;
    try {
      if (apiLevel >= 33) {
        const granted = await PermissionsAndroid.check(
          PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
        );
        if (!granted) return 'denied';
      }
      if (NativeKratosNotifications) {
        const enabled = await NativeKratosNotifications.areNotificationsEnabled();
        return enabled ? 'granted' : 'denied';
      }
      return 'granted';
    } catch {
      return 'denied';
    }
  }

  async requestNotificationPermission(): Promise<'granted' | 'denied'> {
    if (Platform.OS !== 'android') return 'denied';
    const apiLevel = typeof Platform.Version === 'number' ? Platform.Version : 0;
    try {
      if (apiLevel >= 33) {
        const result = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
          {
            title: 'Kratos Notifications',
            message:
              'Allow notifications for background GPS tracking and two-way SpellboundOS watch controls.',
            buttonPositive: 'Allow',
            buttonNegative: 'Deny',
          }
        );
        if (result !== PermissionsAndroid.RESULTS.GRANTED) {
          return 'denied';
        }
      }
      await this.ensureReady();
      return this.getNotificationPermissionStatus();
    } catch {
      return 'denied';
    }
  }

  async isSpellboundFitInstalled(): Promise<boolean> {
    if (Platform.OS !== 'android' || !NativeKratosNotifications) return false;
    try {
      return await NativeKratosNotifications.isSpellboundFitInstalled();
    } catch {
      return false;
    }
  }

  async isWatchAlertsEnabled(): Promise<boolean> {
    if (this.alertsEnabledCache !== null) return this.alertsEnabledCache;
    try {
      const stored = await AsyncStorage.getItem(WATCH_ALERTS_ENABLED_KEY);
      this.alertsEnabledCache = stored === null ? true : stored === 'true';
      return this.alertsEnabledCache;
    } catch {
      return true;
    }
  }

  async setWatchAlertsEnabled(enabled: boolean): Promise<void> {
    this.alertsEnabledCache = enabled;
    await AsyncStorage.setItem(WATCH_ALERTS_ENABLED_KEY, enabled ? 'true' : 'false');
    if (!enabled) {
      await this.clearWatchControlCard();
    }
  }

  /**
   * Subscribe to interactive actions tapped on the SpellboundOS watch (Pause, Resume,
   * Lap, Stop, Note, Publish Nostr, Keep Local, Test Ack/Reply).
   * Also drains any actions queued while JS was backgrounded.
   */
  subscribeWatchActions(handler: (event: WatchActionPayload) => void): () => void {
    const emitter = this.getEmitter();
    if (!emitter || !NativeKratosNotifications) {
      return () => {};
    }

    const sub = emitter.addListener(EVENT_WATCH_ACTION, (payload: WatchActionPayload) => {
      if (payload?.action) {
        handler(payload);
      }
    });

    NativeKratosNotifications.drainWatchActions()
      .then((pending) => {
        if (Array.isArray(pending)) {
          for (const ev of pending) {
            if (ev?.action) handler(ev);
          }
        }
      })
      .catch(() => {});

    return () => {
      sub.remove();
    };
  }

  /**
   * Post or update in-place the interactive SpellboundOS Watch Workout Control Card.
   * Reuses the same tag+id so SpellboundFit replaces the watch card cleanly without spam.
   */
  async syncWatchControlCard(payload: WatchControlCardPayload): Promise<void> {
    if (Platform.OS !== 'android' || !NativeKratosNotifications) return;
    if (!(await this.isWatchAlertsEnabled())) return;

    const stateTag = payload.isPaused ? 'PAUSED' : 'LIVE';
    const title = `${payload.activityLabel} • ${stateTag}`;
    const elevPart =
      payload.elevationGainMeters && payload.elevationGainMeters >= 10
        ? ` • +${Math.round(payload.elevationGainMeters)}m`
        : '';
    const calPart =
      payload.caloriesKcal && payload.caloriesKcal > 0
        ? ` • ${Math.round(payload.caloriesKcal)} kcal`
        : '';
    const speedPart =
      payload.avgSpeedText && !payload.primaryMetricText.includes('km/h') && !payload.primaryMetricText.includes('mph')
        ? ` • ${payload.avgSpeedText}`
        : '';
    const body = `${payload.distanceText} • ${payload.durationText} • ${payload.primaryMetricText}${speedPart}${calPart}${elevPart}`;

    try {
      await NativeKratosNotifications.postWatchControlCard(title, body, payload.isPaused);
    } catch (error) {
      console.warn('[SpellboundNotifications] Failed to sync watch control card:', error);
    }
  }

  async clearWatchControlCard(): Promise<void> {
    if (Platform.OS !== 'android' || !NativeKratosNotifications) return;
    try {
      await NativeKratosNotifications.clearWatchControlCard();
    } catch {
      // ignore
    }
  }

  async cancelAllNotifications(): Promise<void> {
    if (Platform.OS !== 'android' || !NativeKratosNotifications) return;
    try {
      await NativeKratosNotifications.cancelAllNotifications();
    } catch {
      // ignore
    }
  }

  /**
   * Send a live interactive test notification to SpellboundOS (Confirm + Quick Reply).
   */
  async sendWatchTestPing(): Promise<boolean> {
    if (Platform.OS !== 'android' || !NativeKratosNotifications) return false;
    try {
      await NativeKratosNotifications.postWatchTestPing();
      return true;
    } catch (error) {
      console.warn('[SpellboundNotifications] Failed to post watch test ping:', error);
      return false;
    }
  }

  /**
   * Post a concise non-ongoing split alert tailored for SpellboundOS watch display.
   */
  async notifySplitMilestone(alert: SplitMilestoneAlert): Promise<void> {
    if (Platform.OS !== 'android' || !NativeKratosNotifications) return;
    if (!(await this.isWatchAlertsEnabled())) return;

    const title = `${alert.activityLabel} • Split ${alert.splitNumber} (${alert.splitDistanceLabel})`;
    const elevPart =
      alert.elevationGainMeters && alert.elevationGainMeters >= 10
        ? ` • +${Math.round(alert.elevationGainMeters)}m`
        : '';
    const body = `${alert.primaryMetricText}${elevPart}`;

    try {
      await NativeKratosNotifications.postMilestoneNotification(
        title,
        body,
        `split_${alert.splitNumber}`
      );
    } catch (error) {
      console.warn('[SpellboundNotifications] Failed to post split alert:', error);
    }
  }

  /**
   * Post a non-ongoing completed workout summary with interactive Publish/Local/Note watch actions.
   */
  async notifyWorkoutCompleted(alert: WorkoutSummaryAlert): Promise<void> {
    if (Platform.OS !== 'android' || !NativeKratosNotifications) return;
    if (!(await this.isWatchAlertsEnabled())) return;

    const title = `${alert.activityLabel} Complete`;
    const elevPart =
      alert.elevationGainMeters && alert.elevationGainMeters >= 10
        ? ` • +${Math.round(alert.elevationGainMeters)}m`
        : '';
    const body = `${alert.distanceText} in ${alert.durationText} • ${alert.primaryMetricText}${elevPart}`;

    try {
      await NativeKratosNotifications.postWorkoutSummaryNotification(
        title,
        body,
        alert.workoutId ?? null
      );
    } catch (error) {
      console.warn('[SpellboundNotifications] Failed to post summary alert:', error);
    }
  }

  /**
   * Post a Nostr zap notification phrased for SpellboundFit's NostrClientRegistry.
   */
  async notifyNostrZap(actorName: string, amountSats: number, note?: string): Promise<void> {
    if (Platform.OS !== 'android' || !NativeKratosNotifications) return;
    if (!(await this.isWatchAlertsEnabled())) return;
    const satsStr = `${Math.max(0, Math.round(amountSats)).toLocaleString('en-US')} sats`;
    const body = note ? `zapped you ${satsStr}: ${note}` : `zapped you ${satsStr}`;
    try {
      await NativeKratosNotifications.postNostrInteractionNotification(
        actorName || 'Nostr',
        body,
        'nostr_zap'
      );
    } catch (error) {
      console.warn('[SpellboundNotifications] Failed to post zap alert:', error);
    }
  }

  async notifyNostrLike(actorName: string, workoutTitle?: string): Promise<void> {
    if (Platform.OS !== 'android' || !NativeKratosNotifications) return;
    if (!(await this.isWatchAlertsEnabled())) return;
    const body = workoutTitle ? `liked your ${workoutTitle}` : 'liked your workout';
    try {
      await NativeKratosNotifications.postNostrInteractionNotification(
        actorName || 'Nostr',
        body,
        'nostr_like'
      );
    } catch (error) {
      console.warn('[SpellboundNotifications] Failed to post like alert:', error);
    }
  }

  async notifyNostrComment(actorName: string, comment: string): Promise<void> {
    if (Platform.OS !== 'android' || !NativeKratosNotifications) return;
    if (!(await this.isWatchAlertsEnabled())) return;
    try {
      await NativeKratosNotifications.postNostrInteractionNotification(
        actorName || 'Nostr',
        `commented: ${comment}`,
        'nostr_comment'
      );
    } catch (error) {
      console.warn('[SpellboundNotifications] Failed to post comment alert:', error);
    }
  }
}

export const spellboundNotificationService = new SpellboundNotificationService();
export default spellboundNotificationService;
