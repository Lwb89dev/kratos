/**
 * Weekly running leaderboard from kind 1301 notes (replaces the v1.9.9
 * Supabase DailyLeaderboardService).
 *
 * - Query: running notes since Monday 00:00 local, filtered by the relays
 *   (`#t`). RUNSTR sets created_at to the run's start.
 * - Fast: every connected relay is asked in parallel; the result returns a
 *   moment after the FIRST relay finishes, so one stalled relay can't hold
 *   the board (the old Nostr version's 3-5s problem).
 * - Your own runs from this phone are merged in, so you show up right away
 *   even before (or without) publishing.
 * - Names and pictures: one batched kind 0 query for everyone ranked.
 * - Cached: the screen paints the last board instantly, then refreshes.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  nip19,
  NDKRelaySet,
  NDKSubscriptionCacheUsage,
  type NDKEvent,
  type NDKFilter,
  type NDKKind,
} from '@nostr-dev-kit/ndk';
import { GlobalNDKService } from '../nostr/GlobalNDKService';
import unifiedCache from '../cache/UnifiedNostrCache';
import LocalWorkoutStorageService from '../fitness/LocalWorkoutStorageService';
import { parse1301Event } from '../fitness/parse1301';
import { isRunningLeaderboardWorkout } from '../../utils/isRunningWorkout';
import {
  isSafeHttpsUrl,
  isValidHex64,
  safeJsonParse,
  sanitizeText,
  securityRateLimiter,
} from '../../utils/security';
import {
  RACES,
  rankRace,
  formatRaceTime,
  startOfWeekSeconds,
  type RaceKey,
  type RunForRanking,
} from './bestEfforts';

export interface LeaderboardEntry {
  rank: number;
  npub: string;
  name: string;
  picture?: string;
  formattedScore: string;
  seconds: number;
}

export interface RaceBoard {
  key: RaceKey;
  title: string;
  label: string;
  entries: LeaderboardEntry[];
}

export interface WeeklyLeaderboard {
  weekStart: number; // unix seconds, Monday 00:00 local
  boards: RaceBoard[];
}

const CACHE_KEY = 'leaderboard:weekly';
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // paint-only; refreshed on every visit
const GRACE_MS = 600; // wait after the first relay with data finishes, for the others
const CAP_MS = 4000; // never wait longer than this
const MAX_RELAY_EVENTS = 500; // hard cap against relay flood / OOM DoS
const MAX_OWN_RELAY_EVENTS = 100; // dedicated budget for the signed-in user's own weekly runs
const MAX_EVENT_CONTENT_BYTES = 16_384;

/**
 * Hashtag filter for weekly running leaderboard queries on relays.
 * Deliberately excludes generic app tags like 'RUNSTR' — those match thousands
 * of non-running events (steps, walks, cycling, strength, meditation) and would
 * saturate MAX_RELAY_EVENTS before earlier-in-the-week runs are returned.
 */
export const LEADERBOARD_RUNNING_TAGS: readonly string[] = [
  'Running',
  'running',
  'Run',
  'run',
  'Marathon',
  'marathon',
  'TrailRunning',
  'trail_running',
];

function isTrustedRelayEvent(e: NDKEvent): boolean {
  if (!isValidHex64(e.id) || !isValidHex64(e.pubkey)) return false;
  if (typeof e.content === 'string' && e.content.length > MAX_EVENT_CONTENT_BYTES) return false;
  if (Array.isArray(e.tags) && e.tags.length > 256) return false;
  try {
    return e.verifySignature(false) === true;
  } catch {
    return false;
  }
}

/**
 * Ask each relay in the pool separately and return shortly after the first
 * one sends EOSE (or at the cap). Hard-capped & signature-verified to prevent
 * relay flood DoS and forged leaderboard entries.
 */
async function fetchFromFastestRelays(
  filter: NDKFilter,
  maxEvents: number = MAX_RELAY_EVENTS
): Promise<NDKEvent[]> {
  const ndk = await GlobalNDKService.getInstance();
  const urls = [...ndk.pool.relays.keys()];
  if (urls.length === 0) return [];

  const events = new Map<string, NDKEvent>();
  const subs = urls.map((url) =>
    ndk.subscribe(filter, {
      closeOnEose: true,
      cacheUsage: NDKSubscriptionCacheUsage.ONLY_RELAY,
      relaySet: NDKRelaySet.fromRelayUrls([url], ndk),
    })
  );

  await new Promise<void>((resolve) => {
    let done = false;
    let eoseCount = 0;
    let graceTimer: ReturnType<typeof setTimeout> | null = null;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(cap);
      if (graceTimer) clearTimeout(graceTimer);
      resolve();
    };
    const cap = setTimeout(finish, CAP_MS);
    for (const sub of subs) {
      sub.on('event', (e: NDKEvent) => {
        if (done || events.size >= maxEvents) {
          finish();
          return;
        }
        if (events.has(e.id)) return;
        if (!isTrustedRelayEvent(e)) return;
        events.set(e.id, e);
        if (events.size >= maxEvents) finish();
      });
      sub.once('eose', () => {
        eoseCount += 1;
        if (eoseCount >= subs.length) {
          finish();
          return;
        }
        // Only start the short grace timer once at least one relay returned data,
        // so a fast empty/cold relay cannot cut off slower relays before they reply.
        if (events.size > 0 && !graceTimer) {
          graceTimer = setTimeout(finish, GRACE_MS);
        }
      });
    }
  });
  for (const sub of subs) {
    sub.removeAllListeners('event');
    sub.removeAllListeners('eose');
    sub.stop();
  }
  return [...events.values()];
}

async function fetchProfiles(
  pubkeys: string[]
): Promise<Map<string, { name?: string; picture?: string }>> {
  const profiles = new Map<string, { name?: string; picture?: string; at: number }>();
  const safePubkeys = pubkeys.filter(isValidHex64).slice(0, 100);
  if (safePubkeys.length === 0) return profiles;
  const events = await fetchFromFastestRelays(
    {
      kinds: [0 as NDKKind],
      authors: safePubkeys,
      limit: safePubkeys.length * 2,
    },
    250
  );
  for (const e of events) {
    const at = e.created_at ?? 0;
    if ((profiles.get(e.pubkey)?.at ?? -1) >= at) continue;
    const c = safeJsonParse<Record<string, unknown>>(e.content || '{}', 8192);
    if (!c || typeof c !== 'object') continue;
    const rawName = c.display_name || c.displayName || c.name;
    const cleanName = sanitizeText(rawName, 48);
    const safePicture =
      typeof c.picture === 'string' && isSafeHttpsUrl(c.picture) ? c.picture.trim() : undefined;
    profiles.set(e.pubkey, {
      name: cleanName || undefined,
      picture: safePicture,
      at,
    });
  }
  return profiles;
}

/**
 * Pure helper: deduplicates relay and local runs for the same runner within a
 * 60-second start window and 5-second duration window (RUNSTR + Kratos parity).
 */
export interface LeaderboardRunCandidate extends RunForRanking {
  eventId?: string;
  startSeconds?: number;
}

export function mergeLeaderboardRuns(
  relayRuns: LeaderboardRunCandidate[],
  localRuns: LeaderboardRunCandidate[]
): RunForRanking[] {
  const merged: LeaderboardRunCandidate[] = [...relayRuns];
  for (const local of localRuns) {
    const duplicate = merged.some((r) => {
      if (r.pubkey !== local.pubkey) return false;
      if (local.eventId && r.eventId && local.eventId === r.eventId) return true;
      if (
        local.startSeconds !== undefined &&
        r.startSeconds !== undefined &&
        Math.abs(r.startSeconds - local.startSeconds) <= 60 &&
        Math.abs(r.durationSeconds - local.durationSeconds) <= 5
      ) {
        return true;
      }
      return false;
    });
    if (!duplicate) merged.push(local);
  }
  return merged;
}

/** This week's foot-running workouts saved on this phone, as the signed-in user. */
async function localRunsThisWeek(
  weekStart: number,
  myHex: string | null
): Promise<LeaderboardRunCandidate[]> {
  if (!myHex) return [];
  const workouts = await LocalWorkoutStorageService.getAllWorkouts();
  return workouts
    .filter((w) => {
      if (!isRunningLeaderboardWorkout(w)) return false;
      if (w.source === 'manual_entry' || w.nostrDataSource === 'manual') return false;
      const startSec = new Date(w.startTime).getTime() / 1000;
      return Number.isFinite(startSec) && startSec >= weekStart;
    })
    .map((w) => ({
      pubkey: myHex.toLowerCase(),
      eventId: w.nostrEventId,
      startSeconds: Math.floor(new Date(w.startTime).getTime() / 1000),
      distanceMeters: w.distance ?? 0,
      durationSeconds: w.duration,
      splits: w.splits,
    }));
}

const shortNpub = (npub: string) => `${npub.slice(0, 10)}…${npub.slice(-4)}`;

class NostrLeaderboardServiceClass {
  /** Last board for this week, for an instant first paint. */
  async getCached(): Promise<WeeklyLeaderboard | null> {
    const cached = await unifiedCache.getCachedAsync<WeeklyLeaderboard>(CACHE_KEY);
    return cached && cached.weekStart === startOfWeekSeconds() ? cached : null;
  }

  /** Fetch this week's notes and rebuild the board (rate-limited). Never throws. */
  async refresh(): Promise<WeeklyLeaderboard> {
    const weekStart = startOfWeekSeconds();
    if (!securityRateLimiter.allow('leaderboard_refresh', 3, 30_000)) {
      return (await this.getCached()) ?? { weekStart, boards: [] };
    }
    try {
      const rawMyHex = await AsyncStorage.getItem('@runstr:hex_pubkey');
      const myHex = rawMyHex ? rawMyHex.trim().toLowerCase() : null;
      const validMyHex = myHex && isValidHex64(myHex) ? myHex : null;

      const [boardEvents, ownEvents, localRuns] = await Promise.all([
        fetchFromFastestRelays({
          kinds: [1301 as NDKKind],
          '#t': [...LEADERBOARD_RUNNING_TAGS],
          since: weekStart,
          limit: MAX_RELAY_EVENTS,
        }),
        // Dedicated author query guarantees the signed-in user's own weekly runs
        // (including runs published from RUNSTR or other clients) are never evicted
        // by global relay traffic or missing #t hashtags.
        validMyHex
          ? fetchFromFastestRelays(
              {
                kinds: [1301 as NDKKind],
                authors: [validMyHex],
                since: weekStart,
                limit: MAX_OWN_RELAY_EVENTS,
              },
              MAX_OWN_RELAY_EVENTS
            )
          : Promise.resolve([]),
        localRunsThisWeek(weekStart, validMyHex ?? myHex),
      ]);

      const uniqueEvents = new Map<string, NDKEvent>();
      for (const e of boardEvents) uniqueEvents.set(e.id, e);
      for (const e of ownEvents) uniqueEvents.set(e.id, e);

      const relayRuns: LeaderboardRunCandidate[] = [...uniqueEvents.values()]
        .map((e) =>
          parse1301Event({ id: e.id, pubkey: e.pubkey, created_at: e.created_at ?? 0, tags: e.tags })
        )
        .filter((w) => {
          if (!isRunningLeaderboardWorkout(w)) return false;
          if (w.dataSource === 'manual') return false;
          const startSec = new Date(w.startTime).getTime() / 1000;
          return Number.isFinite(startSec) && startSec >= weekStart;
        })
        .map((w) => ({
          pubkey: w.nostrPubkey.toLowerCase(),
          eventId: w.nostrEventId,
          startSeconds: Math.floor(new Date(w.startTime).getTime() / 1000),
          distanceMeters: w.distance ?? 0,
          durationSeconds: w.duration,
          splits: w.splits,
        }));

      const runs = mergeLeaderboardRuns(relayRuns, localRuns);
      const ranked = RACES.map((race) => ({ race, efforts: rankRace(runs, race) }));
      const authors = [...new Set(ranked.flatMap((r) => r.efforts.map((e) => e.pubkey)))];
      const profiles = await fetchProfiles(authors);

      const board: WeeklyLeaderboard = {
        weekStart,
        boards: ranked.map(({ race, efforts }) => ({
          key: race.key,
          title: race.title,
          label: race.label,
          entries: efforts.map((e, i) => {
            const npub = nip19.npubEncode(e.pubkey);
            const profile = profiles.get(e.pubkey);
            return {
              rank: i + 1,
              npub,
              name: profile?.name ?? shortNpub(npub),
              picture: profile?.picture,
              seconds: e.seconds,
              formattedScore: formatRaceTime(e.seconds),
            };
          }),
        })),
      };
      await unifiedCache.set(CACHE_KEY, board, CACHE_TTL_MS);
      return board;
    } catch (error) {
      console.warn('[Leaderboard] refresh failed:', error);
      return (await this.getCached()) ?? { weekStart, boards: [] };
    }
  }
}

export const NostrLeaderboardService = new NostrLeaderboardServiceClass();
