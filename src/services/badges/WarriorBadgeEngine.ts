/**
 * WarriorBadgeEngine — Pure deterministic achievement & fair-play distance engine
 * (Zero React Native / NDK imports — 100% unit-testable)
 *
 * Design guarantees:
 * 1. RUNSTR & Kratos retrocompatibility:
 *    Counts local GPS (`gps_tracker`), SpellboundOS (`spellboundos`), and verified
 *    imported Nostr kind 1301 workouts (`imported_nostr`, including historical RUNSTR
 *    runs/rides/hikes/walks) unless explicitly tagged `manual`.
 * 2. Fair-play physical plausibility guardrails:
 *    - Strictly excludes `manual_entry`, `daily_steps`, and `nostrDataSource === 'manual'`.
 *    - Rejects implausible average speeds per sport (e.g. car rides logged as running).
 *    - Deduplicates overlapping workout time windows (> 50% overlap of the shorter
 *      session) and duplicate `id`/`nostrEventId` so watch+phone or re-imported
 *      RUNSTR events never double-count.
 * 3. Monotonic unlock preservation ("gli achievement non vanno persi"):
 *    Previously unlocked badges are NEVER revoked when reconciling, and retain
 *    their earliest `unlockedAt` timestamp and NIP-58 claim/profile state.
 */

import {
  MOVEMENT_ACTIVITY_LIST,
  normalizeMovementActivityType,
  type MovementActivityType,
} from '../../config/activities';
import {
  WARRIOR_BADGES,
  WARRIOR_BADGE_BY_ID,
  getBadgesForSport,
  type WarriorBadgeDefinition,
} from '../../config/warriorBadges';

export interface BadgeWorkoutInput {
  id: string;
  type?: string | null;
  startTime: string;
  endTime?: string;
  duration: number; // seconds
  distance?: number; // meters
  source?: 'gps_tracker' | 'manual_entry' | 'daily_steps' | 'imported_nostr' | 'spellboundos' | string;
  nostrEventId?: string;
  nostrDataSource?: 'gps' | 'manual' | 'healthkit' | 'RUNSTR' | 'spellboundos' | string;
}

export interface PersistedBadgeUnlock {
  badgeId: string;
  unlockedAt: number; // epoch ms
  /** Verified NIP-58 kind 8 award event ID (if issued by pinned official issuer) */
  nip58AwardEventId?: string;
  /** True after user explicitly added this award to their Nostr kind 10008 profile */
  shownOnNostrProfile?: boolean;
  /** True after user shared a milestone kind 1 note */
  sharedAsNoteEventId?: string;
}

export interface SportBadgeProgress {
  sport: MovementActivityType;
  validatedMeters: number;
  workoutCount: number;
  unlockedCount: number;
  totalTiers: number;
  highestUnlocked: WarriorBadgeDefinition | null;
  nextTarget: WarriorBadgeDefinition | null;
  previousThresholdMeters: number;
  /** 0..1 progress toward next tier (1 when all tiers unlocked) */
  progressFraction: number;
}

export interface PantheonProgress {
  definition: WarriorBadgeDefinition;
  unlocked: boolean;
  totalValidatedMeters: number;
  activeSportsCount: number;
  tierThreeSportsCount: number;
  progressFraction: number;
}

export interface WarriorBadgeReconcileResult {
  unlocks: PersistedBadgeUnlock[];
  newlyUnlocked: WarriorBadgeDefinition[];
  sportProgress: Record<MovementActivityType, SportBadgeProgress>;
  pantheonProgress: PantheonProgress;
  totalValidatedMeters: number;
  totalEligibleWorkouts: number;
  rejectedCount: number;
  deduplicatedCount: number;
}

/**
 * Sustained average-speed plausibility ceilings (m/s) per sport.
 * Deliberately generous for elite athletes / steep descents while still catching
 * obvious motorized GPS glitches (car/train).
 */
const MAX_AVG_SPEED_MPS: Record<MovementActivityType, number> = {
  running: 7.5, // ~27 km/h
  marathon: 7.2, // ~26 km/h
  trail_running: 7.0, // ~25.2 km/h
  walking: 3.6, // ~13 km/h (elite race walk)
  hiking: 4.5, // ~16.2 km/h
  cycling: 19.5, // ~70 km/h
  gravel: 16.5, // ~59.4 km/h
  mtb: 15.5, // ~55.8 km/h
  nordic_skiing: 15.0, // ~54 km/h
  ski_touring: 16.5, // ~59.4 km/h
};

/** Max single-session distance cap (meters) to block corrupted/forged telemetry. */
const MAX_SESSION_DISTANCE_M: Record<MovementActivityType, number> = {
  running: 250_000,
  marathon: 300_000,
  trail_running: 350_000,
  walking: 200_000,
  hiking: 200_000,
  cycling: 600_000,
  gravel: 500_000,
  mtb: 350_000,
  nordic_skiing: 300_000,
  ski_touring: 200_000,
};

const MIN_ELIGIBLE_DISTANCE_M = 200;
const MIN_ELIGIBLE_DURATION_S = 60;
const OVERLAP_RATIO_THRESHOLD = 0.5;

interface NormalizedEligibleWorkout {
  id: string;
  nostrEventId?: string;
  sport: MovementActivityType;
  startMs: number;
  endMs: number;
  durationSec: number;
  distanceMeters: number;
  priority: number; // gps_tracker > spellboundos > imported_nostr
}

function sourcePriority(source?: string): number {
  if (source === 'gps_tracker') return 3;
  if (source === 'spellboundos') return 2;
  return 1;
}

/**
 * Checks whether a single workout is eligible for Warrior Badges.
 * Returns normalized workout or null if excluded/implausible.
 */
export function evaluateWorkoutEligibility(
  workout: BadgeWorkoutInput
): NormalizedEligibleWorkout | null {
  if (!workout) return null;

  // Exclude manual entries and daily step aggregates
  if (workout.source === 'manual_entry' || workout.source === 'daily_steps') {
    return null;
  }
  if (workout.nostrDataSource?.toLowerCase() === 'manual') {
    return null;
  }

  const sport = normalizeMovementActivityType(workout.type);
  if (!sport) return null;

  const distance = Number(workout.distance ?? 0);
  const duration = Number(workout.duration ?? 0);
  if (
    !Number.isFinite(distance) ||
    !Number.isFinite(duration) ||
    distance < MIN_ELIGIBLE_DISTANCE_M ||
    duration < MIN_ELIGIBLE_DURATION_S
  ) {
    return null;
  }

  if (distance > MAX_SESSION_DISTANCE_M[sport]) {
    return null;
  }

  const avgSpeedMps = distance / duration;
  if (avgSpeedMps > MAX_AVG_SPEED_MPS[sport]) {
    return null;
  }

  const startMs = Date.parse(workout.startTime);
  if (!Number.isFinite(startMs) || startMs <= 0) return null;
  const parsedEnd = workout.endTime ? Date.parse(workout.endTime) : NaN;
  const endMs =
    Number.isFinite(parsedEnd) && parsedEnd > startMs
      ? parsedEnd
      : startMs + Math.round(duration * 1000);

  return {
    id: workout.id,
    nostrEventId: workout.nostrEventId,
    sport,
    startMs,
    endMs,
    durationSec: duration,
    distanceMeters: Math.round(distance),
    priority: sourcePriority(workout.source),
  };
}

/**
 * Deduplicates eligible workouts by exact id, nostrEventId, or >50% time-window overlap
 * (keeps highest source priority, then longest validated distance).
 */
function deduplicateEligibleWorkouts(
  items: NormalizedEligibleWorkout[]
): { accepted: NormalizedEligibleWorkout[]; deduplicatedCount: number } {
  // Sort so higher priority & longer workouts win deterministic tie-breaks
  const sorted = [...items].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    if (b.distanceMeters !== a.distanceMeters) return b.distanceMeters - a.distanceMeters;
    return a.startMs - b.startMs;
  });

  const accepted: NormalizedEligibleWorkout[] = [];
  const seenIds = new Set<string>();
  const seenEventIds = new Set<string>();
  let deduplicatedCount = 0;

  for (const w of sorted) {
    if (seenIds.has(w.id)) {
      deduplicatedCount++;
      continue;
    }
    if (w.nostrEventId && seenEventIds.has(w.nostrEventId)) {
      deduplicatedCount++;
      continue;
    }

    const overlapsExisting = accepted.some((existing) => {
      const overlapStart = Math.max(existing.startMs, w.startMs);
      const overlapEnd = Math.min(existing.endMs, w.endMs);
      if (overlapEnd <= overlapStart) return false;
      const overlapMs = overlapEnd - overlapStart;
      const shorterMs = Math.max(
        1,
        Math.min(existing.endMs - existing.startMs, w.endMs - w.startMs)
      );
      return overlapMs / shorterMs > OVERLAP_RATIO_THRESHOLD;
    });

    if (overlapsExisting) {
      deduplicatedCount++;
      continue;
    }

    seenIds.add(w.id);
    if (w.nostrEventId) seenEventIds.add(w.nostrEventId);
    accepted.push(w);
  }

  return { accepted, deduplicatedCount };
}

/**
 * Merge two persisted unlock lists monotonically so no achievement or NIP-58 metadata
 * is ever lost across backup restores, sign-out stashes, or RUNSTR backfills.
 */
export function mergePersistedBadgeUnlocks(
  a: PersistedBadgeUnlock[],
  b: PersistedBadgeUnlock[]
): PersistedBadgeUnlock[] {
  const byId = new Map<string, PersistedBadgeUnlock>();
  for (const entry of [...a, ...b]) {
    if (!entry || !WARRIOR_BADGE_BY_ID[entry.badgeId]) continue;
    const prev = byId.get(entry.badgeId);
    if (!prev) {
      byId.set(entry.badgeId, { ...entry });
      continue;
    }
    byId.set(entry.badgeId, {
      badgeId: entry.badgeId,
      unlockedAt: Math.min(prev.unlockedAt, entry.unlockedAt),
      nip58AwardEventId: prev.nip58AwardEventId || entry.nip58AwardEventId,
      shownOnNostrProfile: Boolean(prev.shownOnNostrProfile || entry.shownOnNostrProfile),
      sharedAsNoteEventId: prev.sharedAsNoteEventId || entry.sharedAsNoteEventId,
    });
  }
  return [...byId.values()].sort((x, y) => x.unlockedAt - y.unlockedAt);
}

/**
 * Compute per-sport progress, Pantheon Supreme progress, and reconcile monotonic unlocks.
 */
export function reconcileWarriorBadges(
  workouts: BadgeWorkoutInput[],
  existingUnlocks: PersistedBadgeUnlock[] = [],
  nowMs: number = Date.now()
): WarriorBadgeReconcileResult {
  const eligibleRaw: NormalizedEligibleWorkout[] = [];
  let rejectedCount = 0;

  for (const w of workouts) {
    const evaluated = evaluateWorkoutEligibility(w);
    if (evaluated) {
      eligibleRaw.push(evaluated);
    } else {
      rejectedCount++;
    }
  }

  const { accepted, deduplicatedCount } = deduplicateEligibleWorkouts(eligibleRaw);

  const metersBySport = new Map<MovementActivityType, number>();
  const countBySport = new Map<MovementActivityType, number>();
  for (const cfg of MOVEMENT_ACTIVITY_LIST) {
    metersBySport.set(cfg.id, 0);
    countBySport.set(cfg.id, 0);
  }

  let totalValidatedMeters = 0;
  for (const w of accepted) {
    metersBySport.set(w.sport, (metersBySport.get(w.sport) ?? 0) + w.distanceMeters);
    countBySport.set(w.sport, (countBySport.get(w.sport) ?? 0) + 1);
    totalValidatedMeters += w.distanceMeters;
  }

  // Index existing monotonic unlocks
  const existingMap = new Map<string, PersistedBadgeUnlock>();
  for (const u of existingUnlocks) {
    if (u && WARRIOR_BADGE_BY_ID[u.badgeId]) {
      existingMap.set(u.badgeId, { ...u });
    }
  }

  const newlyUnlocked: WarriorBadgeDefinition[] = [];
  const sportProgress = {} as Record<MovementActivityType, SportBadgeProgress>;

  let activeSportsCount = 0;
  let tierThreeSportsCount = 0;

  for (const cfg of MOVEMENT_ACTIVITY_LIST) {
    const sport = cfg.id;
    const sportMeters = metersBySport.get(sport) ?? 0;
    const sportCount = countBySport.get(sport) ?? 0;
    if (sportMeters > 0) activeSportsCount++;

    const badges = getBadgesForSport(sport);
    let highestUnlocked: WarriorBadgeDefinition | null = null;
    let unlockedCount = 0;

    for (const def of badges) {
      const previouslyUnlocked = existingMap.has(def.id);
      const crossedNow = sportMeters >= def.thresholdMeters;
      if (crossedNow && !previouslyUnlocked) {
        existingMap.set(def.id, { badgeId: def.id, unlockedAt: nowMs });
        newlyUnlocked.push(def);
      }
      if (previouslyUnlocked || crossedNow) {
        unlockedCount++;
        highestUnlocked = def;
      }
    }

    if (highestUnlocked && highestUnlocked.tier >= 3) {
      tierThreeSportsCount++;
    }

    const nextTarget = badges.find((b) => !existingMap.has(b.id)) ?? null;
    const previousThresholdMeters = highestUnlocked ? highestUnlocked.thresholdMeters : 0;
    let progressFraction = 1;
    if (nextTarget) {
      const span = Math.max(1, nextTarget.thresholdMeters - previousThresholdMeters);
      progressFraction = Math.min(
        1,
        Math.max(0, (sportMeters - previousThresholdMeters) / span)
      );
    }

    sportProgress[sport] = {
      sport,
      validatedMeters: sportMeters,
      workoutCount: sportCount,
      unlockedCount,
      totalTiers: badges.length,
      highestUnlocked,
      nextTarget,
      previousThresholdMeters,
      progressFraction,
    };
  }

  // Evaluate Pantheon Supreme Badge
  const pantheonDef = WARRIOR_BADGES.find((b) => b.sport === 'pantheon')!;
  const pantheonPreviouslyUnlocked = existingMap.has(pantheonDef.id);
  const meetsDistancePath =
    totalValidatedMeters >= pantheonDef.thresholdMeters &&
    activeSportsCount >= (pantheonDef.minDistinctSports ?? 3);
  const meetsChampionPath = tierThreeSportsCount >= (pantheonDef.minTierThreeSports ?? 3);
  const pantheonUnlockedNow = meetsDistancePath || meetsChampionPath;

  if (pantheonUnlockedNow && !pantheonPreviouslyUnlocked) {
    existingMap.set(pantheonDef.id, { badgeId: pantheonDef.id, unlockedAt: nowMs });
    newlyUnlocked.push(pantheonDef);
  }

  const pantheonUnlocked = pantheonPreviouslyUnlocked || pantheonUnlockedNow;
  const distFrac = Math.min(1, totalValidatedMeters / pantheonDef.thresholdMeters);
  const champFrac = Math.min(1, tierThreeSportsCount / (pantheonDef.minTierThreeSports ?? 3));

  const pantheonProgress: PantheonProgress = {
    definition: pantheonDef,
    unlocked: pantheonUnlocked,
    totalValidatedMeters,
    activeSportsCount,
    tierThreeSportsCount,
    progressFraction: pantheonUnlocked ? 1 : Math.max(distFrac * (activeSportsCount >= 3 ? 1 : activeSportsCount / 3), champFrac),
  };

  return {
    unlocks: [...existingMap.values()].sort((a, b) => a.unlockedAt - b.unlockedAt),
    newlyUnlocked,
    sportProgress,
    pantheonProgress,
    totalValidatedMeters,
    totalEligibleWorkouts: accepted.length,
    rejectedCount,
    deduplicatedCount,
  };
}
