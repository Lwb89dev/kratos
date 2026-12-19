/**
 * Pure builders for taking a published route map back off Nostr (no RN/NDK imports).
 *
 * A route map leaks location in two places: the kind 33301 map event and the
 * location tags (polyline, g, bounds, altitude) of the kind 1301 note published
 * with it. Removing it means:
 * 1. a kind 33301 tombstone with the same `d` tag (replaces the map on any relay
 *    that follows NIP-01 addressable-event rules, even if it ignores deletions),
 * 2. a NIP-09 kind 5 deletion request for the map and the old 1301 note,
 * 3. a fresh kind 1301 note built with the map OFF, so the run stays on Nostr.
 */

import type { LocalWorkout } from '../fitness/LocalWorkoutStorageService';
import { KRATOS_ROUTE_MAP_KIND, type PublishableWorkout } from './run1301';

export const DELETION_KIND = 5;

export interface UnsignedEventDraft {
  kind: number;
  tags: string[][];
  content: string;
  createdAt: number;
}

export const routeMapDTag = (workoutId: string): string => `route:${workoutId}`;

/**
 * Whether a run's route map may be on Nostr: published with the map ON, or a map
 * event id is known, or it was published by an older build that did not record
 * the choice (undefined) and has a GPS route.
 */
export function mapMayBeOnNostr(
  w: { routeMapShared?: boolean; routeNostrEventId?: string; routePoints?: unknown[] },
  onNostr: boolean
): boolean {
  if (w.routeMapShared === true || !!w.routeNostrEventId) return true;
  return w.routeMapShared === undefined && onNostr && (w.routePoints?.length ?? 0) >= 2;
}

/** Empty kind 33301 with the same `d` tag: newer, so it replaces the published map. */
export function buildRouteMapTombstone(workoutId: string, nowSec: number): UnsignedEventDraft {
  return {
    kind: KRATOS_ROUTE_MAP_KIND,
    tags: [
      ['d', routeMapDTag(workoutId)],
      ['alt', 'Route map removed by its author'],
    ],
    content: '',
    createdAt: nowSec,
  };
}

/** NIP-09 deletion request for the map event (by id and by address) and the old 1301 note. */
export function buildRouteMapDeletion(
  pubkey: string,
  workoutId: string,
  ids: { kind1301EventId?: string; routeEventId?: string },
  nowSec: number
): UnsignedEventDraft {
  const tags: string[][] = [];
  if (ids.kind1301EventId) tags.push(['e', ids.kind1301EventId]);
  if (ids.routeEventId) tags.push(['e', ids.routeEventId]);
  tags.push(['a', `${KRATOS_ROUTE_MAP_KIND}:${pubkey}:${routeMapDTag(workoutId)}`]);
  if (ids.kind1301EventId) tags.push(['k', '1301']);
  tags.push(['k', String(KRATOS_ROUTE_MAP_KIND)]);
  return {
    kind: DELETION_KIND,
    tags,
    content: 'Route map removed by its author',
    createdAt: nowSec,
  };
}

/** The run as a kind 1301 input with the map forced OFF and no coordinates at all. */
export function toMapFreePublishable(
  local: LocalWorkout,
  userId: string,
  unitSystem: 'metric' | 'imperial'
): PublishableWorkout {
  return {
    id: local.id,
    userId,
    type: local.type as PublishableWorkout['type'],
    startTime: local.startTime,
    endTime: local.endTime,
    duration: local.duration,
    distance: local.distance,
    calories: local.calories,
    source: local.source as PublishableWorkout['source'],
    syncedAt: new Date().toISOString(),
    sourceApp: 'Kratos',
    elevationGain: local.elevation,
    elevationLoss: local.elevationLoss,
    terrain: local.terrain,
    speed: local.speed,
    maxSpeed: local.maxSpeed,
    pace: local.pace,
    splits: local.splits,
    notes: local.notes,
    unitSystem,
    canSyncToNostr: true,
    metadata: local.steps ? { steps: local.steps } : undefined,
    routePoints: undefined,
    positions: undefined,
    includeRouteMap: false,
  } as PublishableWorkout;
}
