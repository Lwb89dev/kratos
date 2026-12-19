/**
 * Nostr1301ImportService - merges the user's kind 1301 notes from relays into
 * local history. Runs as a throttled background backfill on login, and on
 * demand from Settings → Import. Only ever adds.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { nip19, NDKSubscriptionCacheUsage, type NDKEvent, type NDKKind } from '@nostr-dev-kit/ndk';
import { parse1301Event } from './parse1301';
import { GlobalNDKService } from '../nostr/GlobalNDKService';
import LocalWorkoutStorageService from './LocalWorkoutStorageService';
import type { WorkoutType } from '../../types/workout';
import type { NostrWorkout } from '../../types/nostrWorkout';
import { normalizeActivityType } from '../../utils/activityInference';
import { isValidHex64, securityRateLimiter } from '../../utils/security';
import { WarriorBadgeStorageService } from '../badges/WarriorBadgeStorageService';

export interface ImportResult {
  success: boolean;
  /** Runs actually added; ones already on the phone are not counted */
  totalImported: number;
  error?: string;
}

export class Nostr1301ImportService {
  private static instance: Nostr1301ImportService;

  // Throttle for the automatic background backfill (Step 5) — the widened
  // dedup makes a full fetch on every launch *correct*, but it is still
  // wasteful without relay-level `since` filtering, so gate at the call
  // site instead.
  private static readonly BACKFILL_TS_KEY = '@runstr:last_1301_backfill';
  private static readonly BACKFILL_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours

  private constructor() {}

  static getInstance(): Nostr1301ImportService {
    if (!Nostr1301ImportService.instance) {
      Nostr1301ImportService.instance = new Nostr1301ImportService();
    }
    return Nostr1301ImportService.instance;
  }

  /**
   * Settings → Import: fetch the user's 1301 history now and merge anything
   * missing into local storage. Same bulk, deduped save as the background
   * backfill, without the throttle.
   */
  async importUserHistory(pubkey: string): Promise<ImportResult> {
    if (!securityRateLimiter.allow('nostr_1301_import', 3, 60_000)) {
      return {
        success: false,
        totalImported: 0,
        error: 'Please wait a moment before importing again.',
      };
    }
    try {
      await GlobalNDKService.getInstance();
      await GlobalNDKService.waitForMinimumConnection(1, 5000);
      const nostrWorkouts = await this.fetchUserWorkouts(pubkey);
      const totalImported = await this.mergeIntoLocal(nostrWorkouts);
      return { success: true, totalImported };
    } catch (error) {
      console.error('❌ Nostr workout import failed:', error);
      return {
        success: false,
        totalImported: 0,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * The user's kind 1301 notes from relays (up to 500), newest first.
   * Resolves on EOSE, or after 5s if a relay never sends one. Never throws:
   * any failure returns [], which callers treat as "nothing new".
   */
  private async fetchUserWorkouts(pubkey: string): Promise<NostrWorkout[]> {
    if (!pubkey) return [];
    try {
      const hexPubkey = (
        pubkey.startsWith('npub1')
          ? (nip19.decode(pubkey).data as string)
          : pubkey
      ).toLowerCase();
      if (!isValidHex64(hexPubkey)) return [];
      const ndk = await GlobalNDKService.getInstance();
      const events: NDKEvent[] = [];
      const seenIds = new Set<string>();
      const subscription = ndk.subscribe(
        { kinds: [1301 as NDKKind], authors: [hexPubkey], limit: 1000 },
        { cacheUsage: NDKSubscriptionCacheUsage.ONLY_RELAY }
      );

      await new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          subscription.removeAllListeners('event');
          subscription.removeAllListeners('eose');
          subscription.stop();
          resolve();
        };
        subscription.on('event', (event: NDKEvent) => {
          if (done || events.length >= 1000) {
            finish();
            return;
          }
          if (event.kind !== 1301) return;
          if (!isValidHex64(event.id) || seenIds.has(event.id)) return;
          if (event.pubkey?.toLowerCase() !== hexPubkey) return;
          if (Array.isArray(event.tags) && event.tags.length > 256) return;
          try {
            if (event.verifySignature(false) !== true) return;
          } catch {
            return;
          }
          seenIds.add(event.id);
          events.push(event);
          if (events.length >= 1000) finish();
        });
        subscription.on('eose', finish);
        setTimeout(finish, 5000);
      });

      return events
        .map((e) =>
          parse1301Event({
            id: e.id,
            pubkey: e.pubkey,
            created_at: e.created_at ?? 0,
            tags: e.tags,
            content: e.content,
          })
        )
        .sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime());
    } catch (error) {
      console.error('[1301Import] relay fetch failed:', error);
      return [];
    }
  }

  /**
   * Bulk-save relay workouts; returns how many were new. Always dedups on the
   * normalized type, never a raw exercise tag value — otherwise a POWR note
   * tagged 'run' would not match a local 'running' workout.
   */
  private async mergeIntoLocal(nostrWorkouts: NostrWorkout[]): Promise<number> {
    if (!nostrWorkouts.length) return 0;
    const importedCount = await LocalWorkoutStorageService.saveImportedNostrWorkoutsBulk(
      nostrWorkouts.map((w) => ({
        id: w.nostrEventId || w.id,
        type: this.normalizeWorkoutType(w.type),
        startTime: w.startTime,
        endTime: w.endTime,
        duration: w.duration,
        distance: w.distance,
        calories: w.calories,
        reps: w.reps,
        sets: w.sets,
        elevation: w.elevationGain,
        elevationLoss: w.elevationLoss,
        pace: w.pace,
        speed: w.speed,
        maxSpeed: w.maxSpeed,
        terrain: w.terrain,
        steps: w.steps,
        notes: w.notes,
        splits: w.splits,
        nostrDataSource: w.dataSource,
      }))
    );
    // Reconcile historical RUNSTR/Kratos 1301 workouts into Warrior Badges monotonically
    await WarriorBadgeStorageService.syncWithLocalWorkouts().catch(() => {});
    return importedCount;
  }

  /**
   * Whether enough time has passed since the last automatic backfill to run
   * another one. Fails open: a backfill we did not strictly need is
   * harmless, a backfill we skipped forever is missing history.
   */
  private async shouldBackfill(): Promise<boolean> {
    try {
      const raw = await AsyncStorage.getItem(Nostr1301ImportService.BACKFILL_TS_KEY);
      if (!raw) return true;
      const last = Number(raw);
      if (!Number.isFinite(last)) return true;
      // A future-dated timestamp (clock skew, timezone change, DST) would
      // otherwise make `Date.now() - last` negative — always < the interval
      // — and silently disable backfill until wall-clock time catches up.
      // Treat it as "no record" rather than failing closed.
      if (last > Date.now()) return true;
      return Date.now() - last > Nostr1301ImportService.BACKFILL_INTERVAL_MS;
    } catch {
      return true;
    }
  }

  /**
   * Background backfill. Fetches the user's 1301 history and merges anything
   * missing into local storage. Local is the source of truth — this only adds.
   *
   * Never throws: history must render from local storage whether or not relays
   * answer. Failures are logged and swallowed.
   */
  async backfillInBackground(pubkey: string): Promise<void> {
    try {
      if (!(await this.shouldBackfill())) return;

      // fetchUserWorkouts() swallows every internal error
      // (relay connection failures included) and always resolves — even to
      // [] — rather than throwing, so its return value alone cannot tell
      // "the user genuinely has zero 1301 history" apart from "we're
      // offline / relays are unreachable right now". Check connectivity
      // first, without touching that method's signature or behavior, so an
      // offline login isn't stamped as a completed check for the next 6h.
      // Ensure the shared NDK instance exists before waiting on it — if
      // nothing else has touched it yet, waitForMinimumConnection would
      // otherwise see no instance and report "unreachable" immediately.
      await GlobalNDKService.getInstance();
      const relaysReachable = await GlobalNDKService.waitForMinimumConnection(1, 5000);

      const nostrWorkouts = await this.fetchUserWorkouts(pubkey);

      if (relaysReachable) {
        // A genuine attempt reached at least one relay — stamp the full
        // throttle regardless of how many workouts came back (0 is a real,
        // common answer for a brand-new account, not a failure).
        await AsyncStorage.setItem(
          Nostr1301ImportService.BACKFILL_TS_KEY,
          String(Date.now())
        ).catch(() => {});
      } else {
        // Offline / relay outage — this was not a real attempt. Leave the
        // throttle untouched so the very next launch retries, matching the
        // pre-throttle behavior for exactly this case.
        console.log(
          '[1301Backfill] no relays reachable — skipping throttle stamp, will retry next launch'
        );
      }

      const written = await this.mergeIntoLocal(nostrWorkouts);
      console.log(`[1301Backfill] merged ${written} new workout(s) from relays`);
    } catch (error) {
      console.warn('[1301Backfill] failed (local history is unaffected):', error);
    }
  }

  /**
   * Normalize workout type to match LocalWorkout's WorkoutType.
   * Preserves all 10 Kratos movement sports AND all historical RUNSTR aliases
   * so imported RUNSTR/Kratos kind 1301 workouts never collapse to 'other' and
   * never lose earned distance/achievements.
   */
  private normalizeWorkoutType(type: string): WorkoutType {
    const normalized = normalizeActivityType(type);
    if (normalized === 'strength_training') return 'strength';
    return normalized;
  }
}

export default Nostr1301ImportService.getInstance();
