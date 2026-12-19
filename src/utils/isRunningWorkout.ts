/**
 * The single definition of "a run" for display filtering.
 *
 * Phase 1 shows running workouts only. Collection is unaffected — Apple Health
 * and Health Connect keep importing every activity type; this decides what the
 * history surfaces render.
 *
 * Matches exactly, never by substring: 'walking_treadmill' must not read as a
 * run. Consumes the already-normalized workout type — it does not re-derive it.
 */
import { isMovementActivity, normalizeMovementActivityType } from '../config/activities';

const RUNNING_TYPES = new Set(['run', 'running']);
const RUNNING_LEADERBOARD_SPORTS = new Set(['running', 'marathon', 'trail_running']);

export function isRunningWorkout(workout: { type?: string | null }): boolean {
  const type = workout?.type;
  if (!type) return false;
  return RUNNING_TYPES.has(type.trim().toLowerCase());
}

/**
 * Matches all foot-running disciplines eligible for the 5K/10K/Half/Marathon
 * weekly Nostr Arena leaderboard — retrocompatible with both RUNSTR (`run`,
 * `running`, `jog`) and Kratos (`running`, `marathon`, `trail_running`), while
 * strictly excluding cycling, skiing, walking, and hiking.
 */
export function isRunningLeaderboardWorkout(workout: { type?: string | null }): boolean {
  const normalized = normalizeMovementActivityType(workout?.type);
  return normalized !== null && RUNNING_LEADERBOARD_SPORTS.has(normalized);
}

/**
 * Matches all GPS-tracked movement sports supported by Kratos:
 * running, marathon/fondo, trail running, road cycling, gravel, MTB,
 * hiking, walking, nordic skiing, and ski touring.
 */
export function isMovementWorkout(workout: { type?: string | null }): boolean {
  return isMovementActivity(workout?.type);
}
