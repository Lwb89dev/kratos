/**
 * Builds Nostr workout events for Kratos (pure TypeScript — zero RN/NDK imports):
 *
 * 1. `buildRun1301`: Standard NIP-101e `kind: 1301` workout event.
 *    - Always includes non-identifying telemetry (distance, duration, pace/speed,
 *      calories, elevation D+/D-, altitude min/max, terrain, splits).
 *    - ONLY includes map/location tags (`polyline`, `g` geohash, `bounds`) when
 *      the user explicitly leaves `includeRouteMap: true`. When toggled OFF,
 *      ALL coordinates and spatial metadata are stripped completely.
 *
 * 2. `buildRouteMapEvent33301`: Addressable Kratos Route Map event (`kind: 33301`,
 *    NIP-33 parameterized replaceable) carrying compact GeoJSON LineString +
 *    encoded polyline + altitude/terrain/calories telemetry, cross-linked to
 *    the `kind: 1301` workout via an `e` tag. Published ONLY when `includeRouteMap`
 *    is explicitly enabled.
 */

import type { Workout } from '../../types/workout';
import type { Split } from '../activity/SplitTrackingService';
import { splitMilestone } from '../../utils/splitDistance';
import { getActivityConfig } from '../../config/activities';
import {
  applyRoutePrivacyZone,
  computeRouteBounds,
  DEFAULT_PRIVACY_ZONE_METERS,
  encodeGeohash,
  encodePolyline,
  simplifyRoutePoints,
  type RoutePoint,
  type TerrainType,
} from '../../utils/routeGeometry';

export const KRATOS_ROUTE_MAP_KIND = 33301;

export interface PublishableWorkout extends Workout {
  elevationGain?: number;
  elevationLoss?: number;
  altitudeMin?: number;
  altitudeMax?: number;
  altitudeAvg?: number;
  terrain?: TerrainType;
  routePoints?: RoutePoint[];
  /** Explicit privacy switch: when false/omitted, zero GPS coordinates or map tags are published. */
  includeRouteMap?: boolean;
  /**
   * Anti-doxxing home/finish privacy zone (default: true).
   * Trims the first & last 250m of the route and coarsens geohash/coords before publishing.
   */
  privacyZoneEnabled?: boolean;
  privacyZoneMeters?: number;
  unitSystem?: 'metric' | 'imperial';
  nostrEventId?: string;
  sourceApp?: string;
  canSyncToNostr?: boolean;
  notes?: string;
  splits?: Split[];
  positions?: { latitude: number; longitude: number; timestamp: number }[];
  pauseCount?: number;
}

/**
 * Default-deny allowlist for public kind 1301 tags.
 * Spatial tags (`polyline`, `g`, `bounds`) are only emitted when `includeRouteMap === true`.
 */
const PUBLIC_TAGS = new Set([
  'd', 'title', 'exercise', 'duration', 'source', 'client', 't', 'distance',
  'elevation_gain', 'elevation_loss', 'altitude_min', 'altitude_max', 'terrain',
  'calories', 'steps', 'split', 'split_pace', 'avg_pace', 'avg_speed', 'max_speed',
  'data_points', 'recording_pauses', 'workout_start_time',
  'polyline', 'g', 'bounds',
]);

/**
 * Tags that reveal location. Final filter drops them unless `includeRouteMap === true`,
 * independently of the branches above (defense in depth).
 */
const LOCATION_TAGS = new Set([
  'polyline', 'g', 'bounds', 'altitude_min', 'altitude_max', 'data_points',
]);

const pad = (n: number) => n.toString().padStart(2, '0');

/** HH:MM:SS */
export const formatDurationHHMMSS = (seconds: number): string =>
  `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor((seconds % 3600) / 60))}:${pad(Math.floor(seconds % 60))}`;

/** MM:SS */
const formatPaceMMSS = (seconds: number): string =>
  `${pad(Math.floor(seconds / 60))}:${pad(Math.floor(seconds % 60))}`;

const toUnixSeconds = (input: string | Date | number): string => {
  let ms: number;
  if (typeof input === 'string') ms = new Date(input).getTime();
  else if (typeof input === 'number') ms = input < 10000000000 ? input * 1000 : input;
  else if (input instanceof Date) ms = input.getTime();
  else ms = Date.now();
  return Math.floor(ms / 1000).toString();
};

const imperialHeight = (meters: number, imperial: boolean): [string, string] =>
  imperial ? [Math.round(meters * 3.28084).toString(), 'ft'] : [Math.round(meters).toString(), 'm'];

function buildTags(workout: PublishableWorkout, clientVersion: string): string[][] {
  const imperial = workout.unitSystem === 'imperial';
  const activity = getActivityConfig(workout.type);
  const isManual =
    (workout as any).isManualEntry === true ||
    (workout as any).source === 'manual_entry' ||
    (workout as any).source === 'manual';

  const tags: string[][] = [
    ['d', workout.id],
    ['title', activity.kind1301Title],
    ['exercise', activity.kind1301Exercise],
    ['duration', formatDurationHHMMSS(workout.duration)],
    ['source', isManual ? 'manual' : workout.source === 'spellboundos' ? 'spellboundos' : 'gps'],
    ['client', 'Kratos', clientVersion],
    ['t', activity.kind1301Hashtag],
  ];

  // RUNSTR interoperability: also emit parent discipline hashtag so RUNSTR's
  // `#t: ['Running']` / `#t: ['Cycling']` feeds & weekly leaderboards index
  // Kratos marathon/trail runs and gravel/MTB rides seamlessly.
  if (
    (activity.id === 'marathon' || activity.id === 'trail_running') &&
    activity.kind1301Hashtag !== 'Running'
  ) {
    tags.push(['t', 'Running']);
  } else if (
    (activity.id === 'gravel' || activity.id === 'mtb') &&
    activity.kind1301Hashtag !== 'Cycling'
  ) {
    tags.push(['t', 'Cycling']);
  }

  if (workout.distance && workout.distance > 0) {
    const km = (workout.distance / 1000).toFixed(2);
    tags.push(
      imperial
        ? ['distance', (parseFloat(km) * 0.621371).toFixed(2), 'mi']
        : ['distance', km, 'km']
    );
  }
  if (workout.elevationGain && workout.elevationGain > 0) {
    tags.push(['elevation_gain', ...imperialHeight(workout.elevationGain, imperial)]);
  }
  if (workout.elevationLoss && workout.elevationLoss > 0) {
    tags.push(['elevation_loss', ...imperialHeight(workout.elevationLoss, imperial)]);
  }
  // Absolute altitude (meters ASL) can narrow down geographic location; only emit when sharing map
  if (workout.includeRouteMap === true) {
    if (workout.altitudeMin !== undefined && Number.isFinite(workout.altitudeMin)) {
      tags.push(['altitude_min', ...imperialHeight(workout.altitudeMin, imperial)]);
    }
    if (workout.altitudeMax !== undefined && Number.isFinite(workout.altitudeMax)) {
      tags.push(['altitude_max', ...imperialHeight(workout.altitudeMax, imperial)]);
    }
  }
  if (workout.terrain) {
    tags.push(['terrain', workout.terrain]);
  }
  if (workout.calories && workout.calories > 0) {
    tags.push(['calories', Math.round(workout.calories).toString()]);
  }
  const steps = (workout.metadata as any)?.steps;
  if (steps && typeof steps === 'number' && steps > 0) {
    tags.push(['steps', steps.toString()]);
  }

  const splits = workout.splits ?? [];
  if (splits.length > 0) {
    // Splits are named by their distance: the first of a ride (every 5 km) is "5", not "1"
    const marks = splits.map((s) => splitMilestone(s, !imperial));
    splits.forEach((s, i) => tags.push(['split', marks[i].toString(), formatDurationHHMMSS(s.elapsedTime)]));
    splits.forEach((s, i) => {
      const units = Math.max(1, marks[i] - (i > 0 ? marks[i - 1] : 0));
      tags.push(['split_pace', marks[i].toString(), Math.round(s.splitTime / units).toString()]);
    });
  }
  // Pace of the whole workout, not of its complete splits only
  if (splits.length > 0 && workout.distance && workout.distance > 0 && workout.duration > 0) {
    const perUnit = workout.duration / (workout.distance / (imperial ? 1609.34 : 1000));
    tags.push(['avg_pace', formatPaceMMSS(perUnit), imperial ? 'min/mi' : 'min/km']);
  }

  if (workout.speed && workout.speed > 0) {
    const speedVal = imperial ? workout.speed * 0.621371 : workout.speed;
    tags.push(['avg_speed', speedVal.toFixed(1), imperial ? 'mph' : 'km/h']);
  }
  if (workout.maxSpeed && workout.maxSpeed > 0) {
    const maxSpeedVal = imperial ? workout.maxSpeed * 0.621371 : workout.maxSpeed;
    tags.push(['max_speed', maxSpeedVal.toFixed(1), imperial ? 'mph' : 'km/h']);
  }

  // Spatial map tags ONLY when user explicitly opted in to share route map
  if (workout.includeRouteMap === true && workout.routePoints && workout.routePoints.length >= 2) {
    const usePrivacyZone = workout.privacyZoneEnabled !== false;
    const zoneMeters = workout.privacyZoneMeters ?? DEFAULT_PRIVACY_ZONE_METERS;
    const sanitizedPoints = usePrivacyZone
      ? applyRoutePrivacyZone(workout.routePoints, zoneMeters)
      : workout.routePoints;

    if (sanitizedPoints.length >= 2) {
      const simplified = simplifyRoutePoints(sanitizedPoints, 8, 200);
      const polyline = encodePolyline(simplified);
      const bounds = computeRouteBounds(simplified);
      // Use route midpoint + coarse precision-5 geohash (~4.9 km) to avoid pinpointing start/home
      const anchor = simplified[Math.floor(simplified.length / 2)] || simplified[0];
      const decimals = usePrivacyZone ? 4 : 5;

      if (polyline) {
        tags.push(['polyline', polyline]);
      }
      if (anchor) {
        tags.push(['g', encodeGeohash(anchor.lat, anchor.lon, usePrivacyZone ? 5 : 6)]);
      }
      if (bounds) {
        tags.push([
          'bounds',
          bounds.minLat.toFixed(decimals),
          bounds.minLon.toFixed(decimals),
          bounds.maxLat.toFixed(decimals),
          bounds.maxLon.toFixed(decimals),
        ]);
      }
      tags.push(['data_points', simplified.length.toString()]);
    }
  } else if (workout.positions && workout.positions.length > 0 && workout.includeRouteMap === true) {
    tags.push(['data_points', workout.positions.length.toString()]);
  }

  if (workout.pauseCount !== undefined) {
    tags.push(['recording_pauses', workout.pauseCount.toString()]);
  }
  if (workout.startTime) {
    tags.push(['workout_start_time', toUnixSeconds(workout.startTime)]);
  }

  const shareMap = workout.includeRouteMap === true;
  return tags.filter(
    (t) => PUBLIC_TAGS.has(t[0]) && (shareMap || !LOCATION_TAGS.has(t[0]))
  );
}

function buildContent(workout: PublishableWorkout): string {
  if (workout.notes) return workout.notes;
  if (workout.metadata?.notes && workout.metadata.notes.length > 0) return workout.metadata.notes;
  const activity = getActivityConfig(workout.type);
  return `Completed a ${activity.label.toLowerCase()} session with Kratos!`;
}

export function buildRun1301(
  workout: PublishableWorkout,
  clientVersion: string
): { tags: string[][]; content: string; createdAt: number } {
  return {
    tags: buildTags(workout, clientVersion),
    content: buildContent(workout),
    createdAt: workout.startTime
      ? Math.floor(new Date(workout.startTime).getTime() / 1000)
      : Math.floor(Date.now() / 1000),
  };
}

/**
 * Builds a dedicated addressable Kratos Route Map Nostr event (kind 33301) with compact
 * GeoJSON Feature(LineString) in `.content` and spatial + fitness tags.
 * Returns null if `includeRouteMap` is not explicitly true or fewer than 2 route points exist.
 */
export function buildRouteMapEvent33301(
  workout: PublishableWorkout,
  kind1301EventId: string | null,
  clientVersion: string
): { kind: number; tags: string[][]; content: string; createdAt: number } | null {
  if (workout.includeRouteMap !== true || !workout.routePoints || workout.routePoints.length < 2) {
    return null;
  }

  const usePrivacyZone = workout.privacyZoneEnabled !== false;
  const zoneMeters = workout.privacyZoneMeters ?? DEFAULT_PRIVACY_ZONE_METERS;
  const sanitizedPoints = usePrivacyZone
    ? applyRoutePrivacyZone(workout.routePoints, zoneMeters)
    : workout.routePoints;
  if (sanitizedPoints.length < 2) {
    return null;
  }

  const activity = getActivityConfig(workout.type);
  const imperial = workout.unitSystem === 'imperial';
  const simplified = simplifyRoutePoints(sanitizedPoints, 6, 260);
  const polyline = encodePolyline(simplified);
  const bounds = computeRouteBounds(simplified);
  const anchor = simplified[Math.floor(simplified.length / 2)] || simplified[0];
  const decimals = usePrivacyZone ? 4 : 5;

  const tags: string[][] = [
    ['d', `route:${workout.id}`],
    ['alt', `Kratos ${activity.label} GPS route map`],
    ['title', `${activity.label} Route`],
    ['exercise', activity.kind1301Exercise],
    ['duration', formatDurationHHMMSS(workout.duration)],
    ['client', 'Kratos', clientVersion],
    ['t', 'kratos-route'],
    ['t', activity.kind1301Hashtag],
    ['polyline', polyline],
    ['g', encodeGeohash(anchor.lat, anchor.lon, usePrivacyZone ? 5 : 6)],
  ];

  if (kind1301EventId) {
    tags.push(['e', kind1301EventId, '', 'workout']);
  }
  if (bounds) {
    tags.push([
      'bounds',
      bounds.minLat.toFixed(decimals),
      bounds.minLon.toFixed(decimals),
      bounds.maxLat.toFixed(decimals),
      bounds.maxLon.toFixed(decimals),
    ]);
  }
  if (workout.distance && workout.distance > 0) {
    const km = (workout.distance / 1000).toFixed(2);
    tags.push(
      imperial
        ? ['distance', (parseFloat(km) * 0.621371).toFixed(2), 'mi']
        : ['distance', km, 'km']
    );
  }
  if (workout.elevationGain && workout.elevationGain > 0) {
    tags.push(['elevation_gain', ...imperialHeight(workout.elevationGain, imperial)]);
  }
  if (workout.elevationLoss && workout.elevationLoss > 0) {
    tags.push(['elevation_loss', ...imperialHeight(workout.elevationLoss, imperial)]);
  }
  // Absolute altitude (meters ASL) can narrow down geographic location; only emit when sharing map
  if (workout.includeRouteMap === true) {
    if (workout.altitudeMin !== undefined && Number.isFinite(workout.altitudeMin)) {
      tags.push(['altitude_min', ...imperialHeight(workout.altitudeMin, imperial)]);
    }
    if (workout.altitudeMax !== undefined && Number.isFinite(workout.altitudeMax)) {
      tags.push(['altitude_max', ...imperialHeight(workout.altitudeMax, imperial)]);
    }
  }
  if (workout.terrain) {
    tags.push(['terrain', workout.terrain]);
  }
  if (workout.calories && workout.calories > 0) {
    tags.push(['calories', Math.round(workout.calories).toString()]);
  }

  // Standard RFC 7946 GeoJSON Feature(LineString) with [lon, lat, alt?] coordinates
  const geoJson = {
    type: 'Feature',
    properties: {
      schema: 'kratos.route.v1',
      exercise: activity.kind1301Exercise,
      distance_m: Math.round(workout.distance || 0),
      duration_s: Math.round(workout.duration || 0),
      elevation_gain_m: Math.round(workout.elevationGain || 0),
      elevation_loss_m: Math.round(workout.elevationLoss || 0),
      altitude_min_m: workout.altitudeMin,
      altitude_max_m: workout.altitudeMax,
      terrain: workout.terrain ?? 'flat',
      calories: Math.round(workout.calories || 0),
    },
    geometry: {
      type: 'LineString',
      coordinates: simplified.map((p) =>
        p.alt !== undefined
          ? [Number(p.lon.toFixed(decimals)), Number(p.lat.toFixed(decimals)), Math.round(p.alt)]
          : [Number(p.lon.toFixed(decimals)), Number(p.lat.toFixed(decimals))]
      ),
    },
  };

  return {
    kind: KRATOS_ROUTE_MAP_KIND,
    tags,
    content: JSON.stringify(geoJson),
    createdAt: workout.startTime
      ? Math.floor(new Date(workout.startTime).getTime() / 1000)
      : Math.floor(Date.now() / 1000),
  };
}
