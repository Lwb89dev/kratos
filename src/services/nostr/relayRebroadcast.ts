/**
 * relayRebroadcast - finish delivering events that only some relays took.
 *
 * NDK calls an event published as soon as one relay has it. On 2026-12-31 a ride reached
 * one relay of three (the other two were unreachable) and the app just said "On Nostr".
 * Here the signed event is kept, and offered again to the relays that missed it.
 *
 * - Only events that are already signed AND already public on at least one relay are kept;
 *   nothing is signed or published here for the first time.
 * - The queue is bounded in size, age and attempts, and is dropped when the user takes the
 *   map back, deletes the run or signs out.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { NDKEvent, NDKRelaySet, type NostrEvent } from '@nostr-dev-kit/ndk';
import { GlobalNDKService } from './GlobalNDKService';

export const PENDING_REBROADCAST_KEY = '@kratos:pending_rebroadcast';

const MAX_ENTRIES = 30;
const MAX_AGE_MS = 7 * 24 * 3600 * 1000;
const MAX_ATTEMPTS = 40;
const RELAY_TIMEOUT_MS = 6000;
/** Between two rounds, so that coming back to the app often does not hammer the relays. */
const MIN_ROUND_GAP_MS = 60_000;

export interface PendingEntry {
  workoutId: string;
  event: NostrEvent;
  /** Relays that do not have the event yet */
  relays: string[];
  addedAt: number;
  attempts: number;
  /** A map removal (tombstone, NIP-09 deletion): stays queued when the run is deleted */
  removal?: boolean;
}

/** How far one event got. */
export interface RelayDelivery {
  accepted: number;
  total: number;
}

const cleanUrl = (url: string): string => url.replace(/\/+$/, '');

/** Splits the pool's relays into how many took the event and which did not. */
export function relayOutcome(
  accepted: Iterable<{ url?: string } | string> | undefined | null,
  poolUrls: string[]
): { delivery: RelayDelivery; missing: string[] } {
  const got = new Set<string>();
  for (const r of accepted ?? []) {
    const url = typeof r === 'string' ? r : r?.url;
    if (url) got.add(cleanUrl(url));
  }
  const pool = [...new Set(poolUrls.map(cleanUrl))];
  const missing = pool.filter((url) => !got.has(url));
  return { delivery: { accepted: got.size, total: got.size + missing.length }, missing };
}

/** Drops what is too old or was tried too often; keeps the newest entries. */
export function prunePending(entries: PendingEntry[], now: number): PendingEntry[] {
  return entries
    .filter((e) => e.relays.length > 0 && e.attempts < MAX_ATTEMPTS && now - e.addedAt < MAX_AGE_MS)
    .slice(-MAX_ENTRIES);
}

const isEntry = (e: any): e is PendingEntry =>
  !!e &&
  typeof e.workoutId === 'string' &&
  typeof e.event?.id === 'string' &&
  typeof e.event?.sig === 'string' &&
  Array.isArray(e.relays) &&
  e.relays.every((r: unknown) => typeof r === 'string') &&
  typeof e.addedAt === 'number' &&
  typeof e.attempts === 'number';

class RelayRebroadcast {
  /** All reads and writes of the queue run one after another. */
  private lock: Promise<unknown> = Promise.resolve();
  private flushing: Promise<void> | null = null;
  private lastRound = 0;
  /** The run whose event is on its way right now. */
  private sending: { workoutId: string; removal: boolean; done: Promise<unknown> } | null = null;

  private locked<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.lock.then(fn, fn);
    this.lock = run.catch(() => {});
    return run;
  }

  private async read(): Promise<PendingEntry[]> {
    try {
      const parsed = JSON.parse((await AsyncStorage.getItem(PENDING_REBROADCAST_KEY)) ?? '[]');
      return Array.isArray(parsed) ? parsed.filter(isEntry) : [];
    } catch {
      return [];
    }
  }

  private async write(entries: PendingEntry[]): Promise<void> {
    if (entries.length === 0) await AsyncStorage.removeItem(PENDING_REBROADCAST_KEY);
    else await AsyncStorage.setItem(PENDING_REBROADCAST_KEY, JSON.stringify(entries));
  }

  /**
   * Call after a publish that reached at least one relay. Remembers the relays that missed
   * the event and says how far it got. Never throws.
   */
  async record(
    workoutId: string,
    event: NDKEvent,
    accepted: Iterable<{ url?: string }> | undefined | null,
    poolUrls: string[],
    removal = false
  ): Promise<RelayDelivery> {
    const { delivery, missing } = relayOutcome(accepted, poolUrls);
    if (delivery.accepted === 0 || missing.length === 0 || !event.sig) return delivery;
    try {
      const raw = event.rawEvent();
      await this.locked(async () => {
        const entries = (await this.read()).filter((e) => e.event.id !== raw.id);
        entries.push({
          workoutId,
          event: raw,
          relays: missing,
          addedAt: Date.now(),
          attempts: 0,
          ...(removal ? { removal: true } : {}),
        });
        await this.write(prunePending(entries, Date.now()));
      });
    } catch (error) {
      console.warn('[Rebroadcast] Could not queue the event:', error);
    }
    return delivery;
  }

  /**
   * Stop offering a run's published notes to more relays. Queued removals stay. Waits for
   * a send already under way, so that a removal published next comes after it.
   */
  async cancel(workoutId: string): Promise<void> {
    await this.locked(async () => {
      const entries = await this.read();
      const kept = entries.filter((e) => e.workoutId !== workoutId || e.removal);
      if (kept.length !== entries.length) await this.write(kept);
    });
    if (this.sending?.workoutId === workoutId && !this.sending.removal) await this.sending.done;
  }

  /** Offer every queued event to the relays that miss it. Never throws. */
  flush(force = false): Promise<void> {
    if (this.flushing) return this.flushing;
    if (!force && Date.now() - this.lastRound < MIN_ROUND_GAP_MS) return Promise.resolve();
    this.lastRound = Date.now();
    this.flushing = this.round()
      .catch((error) => console.warn('[Rebroadcast] Round failed:', error))
      .finally(() => {
        this.flushing = null;
      });
    return this.flushing;
  }

  private async round(): Promise<void> {
    const ids = await this.locked(async () => {
      const entries = await this.read();
      const kept = prunePending(entries, Date.now());
      if (kept.length !== entries.length) await this.write(kept);
      return kept.map((e) => e.event.id as string);
    });
    if (ids.length === 0) return;
    if (!(await GlobalNDKService.waitForMinimumConnection(1, 5000))) return;
    const ndk = await GlobalNDKService.getInstance();

    // One at a time and in order: a removal must reach a relay after what it removes.
    for (const id of ids) {
      const pool = new Set([...(ndk.pool?.relays?.keys() ?? [])].map(cleanUrl));
      // Read again: the run may have been cancelled meanwhile.
      const entry = (await this.locked(() => this.read())).find((e) => e.event.id === id);
      if (!entry) continue;
      // A relay the user has removed gets nothing more.
      const targets = entry.relays.filter((url) => pool.has(url));
      const got = new Set<string>();
      if (targets.length > 0) {
        try {
          const event = new NDKEvent(ndk, entry.event);
          const publishing = event.publish(
            NDKRelaySet.fromRelayUrls(targets, ndk, false),
            RELAY_TIMEOUT_MS
          );
          this.sending = {
            workoutId: entry.workoutId,
            removal: !!entry.removal,
            done: publishing.catch(() => {}),
          };
          const took = await publishing;
          took.forEach((relay) => got.add(cleanUrl(relay.url)));
        } catch {
          // no relay took it this time
        } finally {
          this.sending = null;
        }
      }
      await this.locked(async () => {
        const entries = await this.read();
        const now = entries.find((e) => e.event.id === id);
        if (!now) return;
        now.relays = targets.filter((url) => !got.has(url));
        now.attempts += 1;
        await this.write(prunePending(entries, Date.now()));
      });
    }
  }
}

export const relayRebroadcast = new RelayRebroadcast();
export default relayRebroadcast;
