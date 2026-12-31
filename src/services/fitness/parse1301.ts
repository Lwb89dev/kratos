/**
 * Turns one kind 1301 note into a NostrWorkout. Pure (no Nostr or React
 * Native imports) so it can be checked with `npx tsx`.
 *
 * Lenient on purpose: notes from other clients (POWR, Amethyst) use different
 * tag names and formats, and every 1301 becomes a workout even when fields
 * are missing. Types are normalized ('run' -> 'running') or inferred from
 * distance and pace.
 */

import type { NostrWorkout } from '../../types/nostrWorkout';
import type { Split } from '../activity/SplitTrackingService';
import { inferActivityTypeSimple, normalizeActivityType } from '../../utils/activityInference';
import { resolveWorkoutStartSeconds } from '../../utils/resolveWorkoutStartTime';
import { sanitizeText } from '../../utils/security';
import type { TerrainType } from '../../utils/routeGeometry';

export interface Raw1301Event {
  id: string;
  pubkey: string;
  created_at: number;
  tags?: string[][];
  content?: string;
}

export function parse1301Event(event: Raw1301Event): NostrWorkout {
  try {
    return parseTags(event);
  } catch (error) {
    console.warn(`[parse1301] unparseable note ${event.id}:`, error);
    // Keep a bare 'other' entry; still honor workout_start_time for dedup
    const fallbackTags = event.tags || [];
    const fallbackStartSeconds = resolveWorkoutStartSeconds(
      fallbackTags,
      event.created_at
    );
    return {
      id: event.id,
      userId: 'nostr_user',
      type: 'other' as any,
      startTime: new Date(fallbackStartSeconds * 1000).toISOString(),
      endTime: new Date((fallbackStartSeconds + 60) * 1000).toISOString(),
      duration: 0,
      distance: 0,
      calories: 0,
      source: 'nostr',
      nostrEventId: event.id,
      nostrPubkey: event.pubkey,
      nostrCreatedAt: event.created_at,
      unitSystem: 'metric' as const,
      syncedAt: new Date().toISOString(),
    };
  }
}

const MAX_TAGS = 256;
const MAX_SPLITS = 200;
const MAX_DISTANCE_M = 500_000;
const MAX_DURATION_S = 604_800; // 7 days
const MAX_ELEVATION_M = 30_000;
const MAX_CALORIES = 50_000;

const clampNum = (n: number, min: number, max: number): number =>
  Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;

const VALID_TERRAINS = new Set<TerrainType>(['flat', 'rolling', 'hilly', 'mountain', 'trail', 'paved']);

const parseLocaleFloat = (raw: string): number => {
  const normalized = raw.trim().replace(',', '.');
  const val = parseFloat(normalized);
  return Number.isFinite(val) ? val : 0;
};

function parseTags(event: Raw1301Event): NostrWorkout {
  const tags = Array.isArray(event.tags) ? event.tags.slice(0, MAX_TAGS) : [];
  let workoutType = 'unknown';
  let duration = 0;
  let distance = 0;
  let calories = 0;
  let steps = 0;
  let sets = 0;
  let reps = 0;
  let weight = 0;
  let mealType: string | undefined;
  let mealSize: string | undefined;
  let terrain: TerrainType | undefined;
  // The note's 'source' tag (gps, manual, healthkit, RUNSTR, spellboundos)
  let dataSource: 'gps' | 'manual' | 'healthkit' | 'RUNSTR' | 'spellboundos' | undefined;
  const hashtags: string[] = [];
  // NEW: Elevation, pace, speed, splits parsing
  let elevationGain = 0;
  let elevationLoss = 0;
  let pace = 0; // canonical seconds per km
  let avgSpeed = 0; // canonical km/h
  let maxSpeed = 0; // canonical km/h
  const splits: Split[] = [];
  const splitsByNum = new Map<number, Split>();
  const splitPaces = new Map<number, number>(); // Safe Map (immune to prototype pollution)

  // Parse tags with support for both runstr and other formats
  for (const tag of tags) {
    if (!Array.isArray(tag) || typeof tag[0] !== 'string') continue;
    // Exercise/activity type - support multiple tag names
    if (tag[0] === 'exercise' && tag[1]) workoutType = tag[1];
    if (tag[0] === 'type' && tag[1]) workoutType = tag[1];
    if (tag[0] === 'activity' && tag[1]) workoutType = tag[1];

    // Duration - support both HH:MM:SS string and raw seconds
    if (tag[0] === 'duration' && tag[1]) {
      const timeStr = tag[1];
      // Check if it's HH:MM:SS format (runstr style)
      if (timeStr.includes(':')) {
        const parts = timeStr
          .split(':')
          .map((p: string) => parseInt(p) || 0);
        if (parts.length === 3) {
          duration = parts[0] * 3600 + parts[1] * 60 + parts[2]; // HH:MM:SS to seconds
        } else if (parts.length === 2) {
          duration = parts[0] * 60 + parts[1]; // MM:SS to seconds
        }
      } else {
        // Raw seconds value
        duration = parseInt(timeStr) || 0;
      }
    }

    // Distance - support with or without unit (tag[2]), case-insensitive & comma-decimal safe
    if (tag[0] === 'distance' && tag[1]) {
      const distValue = parseLocaleFloat(tag[1]);
      const unit = (tag[2] || 'km').trim().toLowerCase();
      // Convert to meters for internal storage
      if (unit === 'km' || unit === 'kilometer' || unit === 'kilometers') {
        distance = distValue * 1000;
      } else if (unit === 'mi' || unit === 'mile' || unit === 'miles') {
        distance = distValue * 1609.344;
      } else if (unit === 'm' || unit === 'meter' || unit === 'meters') {
        distance = distValue;
      } else {
        // Assume km if unit is unrecognized
        distance = distValue * 1000;
      }
    }

    // Calories & Steps
    if (tag[0] === 'calories' && tag[1])
      calories = parseInt(tag[1], 10) || 0;
    if (tag[0] === 'steps' && tag[1])
      steps = parseInt(tag[1], 10) || 0;
    if (tag[0] === 'terrain' && tag[1]) {
      const candidate = tag[1].trim().toLowerCase() as TerrainType;
      if (VALID_TERRAINS.has(candidate)) terrain = candidate;
    }

    // Sets (for strength training)
    if (tag[0] === 'sets' && tag[1]) sets = parseInt(tag[1]) || 0;

    // Reps (for strength training)
    if (tag[0] === 'reps' && tag[1]) reps = parseInt(tag[1]) || 0;

    // Weight (for strength training, optional unit tag[2])
    if (tag[0] === 'weight' && tag[1]) {
      weight = parseFloat(tag[1]) || 0;
      // Note: Unit is in tag[2] but we'll default to lbs
    }

    // Meal type (for diet workouts)
    if (tag[0] === 'meal_type' && tag[1]) {
      mealType = tag[1];
    }

    // Meal size (for diet workouts)
    if (tag[0] === 'meal_size' && tag[1]) {
      mealSize = tag[1];
    }

    // NEW: Elevation gain parsing (supports meters and feet, case-insensitive)
    if (tag[0] === 'elevation_gain' && tag[1]) {
      const value = parseFloat(tag[1]) || 0;
      const unit = (tag[2] || 'm').trim().toLowerCase();
      // Convert feet to meters if needed
      elevationGain = unit === 'ft' || unit === 'feet' ? value * 0.3048 : value;
    }

    // NEW: Elevation loss parsing
    if (tag[0] === 'elevation_loss' && tag[1]) {
      const value = parseFloat(tag[1]) || 0;
      const unit = (tag[2] || 'm').trim().toLowerCase();
      elevationLoss = unit === 'ft' || unit === 'feet' ? value * 0.3048 : value;
    }

    // Average pace parsing (formats: "05:24" MM:SS or raw seconds; normalizes min/mi -> sec/km)
    if (tag[0] === 'avg_pace' && tag[1]) {
      const paceStr = tag[1].trim();
      let rawPace = 0;
      if (paceStr.includes(':')) {
        const parts = paceStr.split(':').map((p: string) => parseInt(p, 10) || 0);
        if (parts.length === 2) {
          rawPace = parts[0] * 60 + parts[1]; // MM:SS to seconds
        } else if (parts.length === 3) {
          rawPace = parts[0] * 3600 + parts[1] * 60 + parts[2];
        }
      } else {
        rawPace = parseInt(paceStr, 10) || 0;
      }
      const paceUnit = (tag[2] || '').trim().toLowerCase();
      pace = paceUnit.includes('mi') ? Math.round(rawPace / 1.609344) : rawPace;
    }

    // Speed parsing (normalizes mph -> km/h)
    if (tag[0] === 'avg_speed' && tag[1]) {
      const rawSpeed = parseLocaleFloat(tag[1]);
      const unit = (tag[2] || 'km/h').trim().toLowerCase();
      avgSpeed = unit.includes('mph') || unit.includes('mi') ? rawSpeed * 1.609344 : rawSpeed;
    }
    if (tag[0] === 'max_speed' && tag[1]) {
      const rawSpeed = parseLocaleFloat(tag[1]);
      const unit = (tag[2] || 'km/h').trim().toLowerCase();
      maxSpeed = unit.includes('mph') || unit.includes('mi') ? rawSpeed * 1.609344 : rawSpeed;
    }

    // Split elapsed time parsing (format: ['split', '1', '00:05:12'])
    if (tag[0] === 'split' && tag[1] && tag[2] && splits.length < MAX_SPLITS) {
      const splitNum = parseInt(tag[1], 10);
      if (!Number.isFinite(splitNum) || splitNum <= 0 || splitNum > MAX_SPLITS) continue;
      if (splitsByNum.has(splitNum)) continue;
      const elapsedStr = tag[2];
      let elapsedTime = 0;
      if (elapsedStr.includes(':')) {
        const parts = elapsedStr.split(':').map((p: string) => parseInt(p, 10) || 0);
        if (parts.length === 3) {
          elapsedTime = parts[0] * 3600 + parts[1] * 60 + parts[2];
        } else if (parts.length === 2) {
          elapsedTime = parts[0] * 60 + parts[1];
        }
      } else {
        elapsedTime = parseInt(elapsedStr, 10) || 0;
      }
      elapsedTime = clampNum(elapsedTime, 0, MAX_DURATION_S);
      const splitObj: Split = {
        number: splitNum,
        distanceKm: splitNum,
        elapsedTime,
        splitTime: 0, // Recomputed accurately after sorting splits by number
        pace: 0, // Will be set from split_pace or splitTime
        timestamp: 0,
      };
      splits.push(splitObj);
      splitsByNum.set(splitNum, splitObj);
    }

    // NEW: Split pace parsing (format: ['split_pace', '1', '312'])
    if (tag[0] === 'split_pace' && tag[1] && tag[2]) {
      const splitNum = parseInt(tag[1], 10);
      const splitPace = clampNum(parseInt(tag[2], 10) || 0, 0, 86_400);
      if (Number.isFinite(splitNum) && splitNum > 0 && splitNum <= MAX_SPLITS) {
        splitPaces.set(splitNum, splitPace);
      }
    }

    // Collect hashtags as fallback activity hint for older RUNSTR / 3rd-party 1301 notes
    if (tag[0] === 't' && tag[1]) {
      hashtags.push(tag[1]);
    }

    // Source identification (to identify RUNSTR, Kratos, SpellboundOS and manual entries)
    if (tag[0] === 'source' && tag[1]) {
      const sourceValue = tag[1].trim().toLowerCase();
      if (sourceValue === 'manual' || sourceValue === 'manual_entry') {
        dataSource = 'manual';
      } else if (sourceValue === 'gps' || sourceValue === 'gps_tracker') {
        dataSource = 'gps';
      } else if (sourceValue === 'healthkit' || sourceValue === 'health_connect') {
        dataSource = 'healthkit';
      } else if (sourceValue === 'spellboundos') {
        dataSource = 'spellboundos';
      } else if (sourceValue === 'runstr') {
        dataSource = 'RUNSTR';
      }
    }
  }

  // Clamp numeric metrics against malformed/adversarial relay payloads
  duration = clampNum(duration, 0, MAX_DURATION_S);
  distance = clampNum(distance, 0, MAX_DISTANCE_M);
  calories = clampNum(calories, 0, MAX_CALORIES);
  steps = clampNum(steps, 0, 500_000);
  elevationGain = clampNum(elevationGain, 0, MAX_ELEVATION_M);
  elevationLoss = clampNum(elevationLoss, 0, MAX_ELEVATION_M);
  pace = clampNum(pace, 0, 86_400);
  avgSpeed = clampNum(avgSpeed, 0, 200);
  maxSpeed = clampNum(maxSpeed, 0, 250);

  // Sort splits first so out-of-order relay tags never corrupt splitTime deltas
  splits.sort((a, b) => a.number - b.number);
  let prevElapsed = 0;
  let prevNumber = 0;
  for (const split of splits) {
    split.splitTime = Math.max(0, split.elapsedTime - prevElapsed);
    // Rides are split every 5 km: number is the distance, so a split may span several
    const units = Math.max(1, split.number - prevNumber);
    prevElapsed = split.elapsedTime;
    prevNumber = split.number;
    const mappedPace = splitPaces.get(split.number);
    if (mappedPace) {
      split.pace = mappedPace;
    } else if (split.splitTime > 0) {
      split.pace = split.splitTime / units;
    }
  }

  // Normalize and infer activity type if needed
  // First try to normalize the parsed type (handles 'run' -> 'running', etc.)
  let finalType = workoutType !== 'unknown'
    ? normalizeActivityType(workoutType)
    : 'unknown';

  // Fallback for legacy RUNSTR / third-party 1301 notes that omit `exercise` and only tag `#t`
  if ((finalType === 'unknown' || finalType === 'other') && hashtags.length > 0) {
    for (const h of hashtags) {
      const fromTag = normalizeActivityType(h);
      if (fromTag !== 'other') {
        finalType = fromTag;
        break;
      }
    }
  }

  // If still unknown or 'other', try to infer from metrics
  if (finalType === 'unknown' || finalType === 'other') {
    finalType = inferActivityTypeSimple({
      distance,
      duration,
      pace: pace > 0 ? pace : undefined,
      elevationGain: elevationGain > 0 ? elevationGain : undefined,
    });
  }

  // Prefer the workout_start_time tag over created_at (publish time) —
  // see resolveWorkoutStartSeconds for why this matters for dedup.
  const startSeconds = resolveWorkoutStartSeconds(tags, event.created_at);

  const cleanNotes = event.content ? sanitizeText(event.content, 500) : '';

  // Every 1301 becomes a workout, even if all fields are missing or zero
  const workout: NostrWorkout = {
    id: event.id,
    userId: 'nostr_user', // Generic for tab display
    type: finalType as any,
    startTime: new Date(startSeconds * 1000).toISOString(),
    endTime: new Date(
      (startSeconds + Math.max(duration, 60)) * 1000
    ).toISOString(), // duration is already in seconds
    duration: duration, // Duration in seconds
    distance: distance, // Distance in meters
    calories: calories,
    steps: steps > 0 ? steps : undefined,
    pace: pace > 0 ? pace : undefined, // Canonical seconds per km
    speed: avgSpeed > 0 ? avgSpeed : undefined, // Canonical km/h
    maxSpeed: maxSpeed > 0 ? maxSpeed : undefined, // Canonical km/h
    terrain,
    notes: cleanNotes || undefined,
    sets: sets > 0 ? sets : undefined, // Strength training
    reps: reps > 0 ? reps : undefined, // Strength training
    weight: weight > 0 ? weight : undefined, // Strength training
    mealType: mealType as any, // Diet tracking
    mealSize: mealSize as any, // Diet tracking
    // Elevation data
    elevationGain: elevationGain > 0 ? elevationGain : undefined,
    elevationLoss: elevationLoss > 0 ? elevationLoss : undefined,
    // Splits data
    splits: splits.length > 0 ? splits : undefined,
    dataSource: dataSource,
    source: 'nostr',
    nostrEventId: event.id,
    nostrPubkey: event.pubkey,
    nostrCreatedAt: event.created_at,
    unitSystem: 'metric' as const,
    syncedAt: new Date().toISOString(),
  };

  return workout;
}
