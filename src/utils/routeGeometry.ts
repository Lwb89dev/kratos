/**
 * Pure 2D Map Projection, Roadstr WGS-84 Vincenty Distance, Polyline, Geohash & Terrain Engine
 * Zero MapLibre / zero native dependencies — fully unit-testable.
 */

import type { MovementActivityType } from '../config/activities';

export interface RoutePoint {
  lat: number;
  lon: number;
  alt?: number;
  ts: number; // Unix ms
  spd?: number; // m/s
  acc?: number; // meters
}

export type TerrainType = 'flat' | 'rolling' | 'hilly' | 'mountain' | 'trail' | 'paved';

export interface TerrainInfo {
  id: TerrainType;
  label: string;
  description: string;
}

export const TERRAIN_CATALOG: Record<TerrainType, TerrainInfo> = {
  flat: { id: 'flat', label: 'Flat', description: '< 8 m/km gain' },
  rolling: { id: 'rolling', label: 'Rolling', description: '8–22 m/km gain' },
  hilly: { id: 'hilly', label: 'Hilly', description: '22–45 m/km gain' },
  mountain: { id: 'mountain', label: 'Mountain', description: '> 45 m/km alpine climb' },
  trail: { id: 'trail', label: 'Trail / Off-Road', description: 'Dirt, singletrack or backcountry' },
  paved: { id: 'paved', label: 'Paved Road', description: 'Asphalt / tarmac' },
};

export const TERRAIN_LIST: TerrainInfo[] = [
  TERRAIN_CATALOG.flat,
  TERRAIN_CATALOG.rolling,
  TERRAIN_CATALOG.hilly,
  TERRAIN_CATALOG.mountain,
  TERRAIN_CATALOG.trail,
  TERRAIN_CATALOG.paved,
];

export interface RouteBounds {
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
}

export interface AltitudeStats {
  minM?: number;
  maxM?: number;
  avgM?: number;
  profile: number[]; // downsampled altitude curve (up to 48 samples)
}

/**
 * WGS-84 ellipsoidal distance in meters (ported from Roadstr's NativeMapDistance.kt).
 * Falls back cleanly to Haversine for antipodal edge cases.
 */
export function vincentyMeters(
  lat1Deg: number,
  lon1Deg: number,
  lat2Deg: number,
  lon2Deg: number
): number {
  if (lat1Deg === lat2Deg && lon1Deg === lon2Deg) return 0;

  const f = 1 / 298.257223563;
  const a = 6_378_137.0;
  const b = 6_356_752.314245;

  const phi1 = (lat1Deg * Math.PI) / 180;
  const phi2 = (lat2Deg * Math.PI) / 180;
  const L = ((lon2Deg - lon1Deg) * Math.PI) / 180;

  const U1 = Math.atan((1 - f) * Math.tan(phi1));
  const U2 = Math.atan((1 - f) * Math.tan(phi2));
  const sinU1 = Math.sin(U1);
  const cosU1 = Math.cos(U1);
  const sinU2 = Math.sin(U2);
  const cosU2 = Math.cos(U2);

  let lambda = L;
  let sinSigma = 0;
  let cosSigma = 0;
  let sigma = 0;
  let cosSqAlpha = 0;
  let cos2SigmaM = 0;
  let iter = 100;

  do {
    const prev = lambda;
    const sinLambda = Math.sin(lambda);
    const cosLambda = Math.cos(lambda);
    sinSigma = Math.sqrt(
      Math.pow(cosU2 * sinLambda, 2) +
        Math.pow(cosU1 * sinU2 - sinU1 * cosU2 * cosLambda, 2)
    );
    if (sinSigma === 0) return 0;
    cosSigma = sinU1 * sinU2 + cosU1 * cosU2 * cosLambda;
    sigma = Math.atan2(sinSigma, cosSigma);
    const sinAlpha = (cosU1 * cosU2 * sinLambda) / sinSigma;
    cosSqAlpha = 1 - sinAlpha * sinAlpha;
    cos2SigmaM = cosSqAlpha !== 0 ? cosSigma - (2 * sinU1 * sinU2) / cosSqAlpha : 0;
    const C = (f / 16) * cosSqAlpha * (4 + f * (4 - 3 * cosSqAlpha));
    lambda =
      L +
      (1 - C) *
        f *
        sinAlpha *
        (sigma +
          C *
            sinSigma *
            (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM)));
    if (Math.abs(lambda - prev) <= 1e-12) break;
  } while (--iter > 0);

  if (iter === 0) {
    // Haversine fallback for near-antipodal points
    const dLat = phi2 - phi1;
    const h =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(phi1) * Math.cos(phi2) * Math.sin(L / 2) ** 2;
    return 2 * 6_371_000 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  }

  const uSq = (cosSqAlpha * (a * a - b * b)) / (b * b);
  const A = 1 + (uSq / 16384) * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq)));
  const B = (uSq / 1024) * (256 + uSq * (-128 + uSq * (74 - 47 * uSq)));
  const deltaSigma =
    B *
    sinSigma *
    (cos2SigmaM +
      (B / 4) *
        (cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM) -
          (B / 6) *
            cos2SigmaM *
            (-3 + 4 * sinSigma * sinSigma) *
            (-3 + 4 * cos2SigmaM * cos2SigmaM)));

  return b * A * (sigma - deltaSigma);
}

/**
 * Compute geographic bounds of a route.
 */
export function computeRouteBounds(points: RoutePoint[]): RouteBounds | null {
  if (!points || points.length === 0) return null;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const p of points) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lon < minLon) minLon = p.lon;
    if (p.lon > maxLon) maxLon = p.lon;
  }
  return { minLat, maxLat, minLon, maxLon };
}

/**
 * Web Mercator projection: convert (lat, lon) to world pixel coordinates at zoom z (tileSize = 256).
 */
export function latLonToWorldPx(
  lat: number,
  lon: number,
  zoom: number,
  tileSize = 256
): { x: number; y: number } {
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const scale = tileSize * Math.pow(2, zoom);
  const x = ((lon + 180) / 360) * scale;
  const latRad = (clampedLat * Math.PI) / 180;
  const y =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * scale;
  return { x, y };
}

/**
 * Inverse Web Mercator projection: convert world pixel coordinates at zoom z back to (lat, lon).
 */
export function worldPxToLatLon(
  x: number,
  y: number,
  zoom: number,
  tileSize = 256
): { lat: number; lon: number } {
  const scale = tileSize * Math.pow(2, zoom);
  const wrappedX = ((x % scale) + scale) % scale;
  const clampedY = Math.max(0, Math.min(scale, y));
  const lon = (wrappedX / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * clampedY) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return {
    lat: Math.max(-85.05112878, Math.min(85.05112878, lat)),
    lon,
  };
}

/**
 * Ground resolution in meters per CSS pixel at a given latitude and zoom.
 */
export function metersPerPixel(lat: number, zoom: number): number {
  const latRad = (lat * Math.PI) / 180;
  return (156543.03392 * Math.cos(latRad)) / Math.pow(2, zoom);
}

/**
 * Compute optimal center & integer zoom level so all route points fit inside width x height with padding.
 */
export function computeFitViewport(
  points: RoutePoint[],
  width: number,
  height: number,
  paddingPx = 36,
  minZoom = 4,
  maxZoom = 17
): { centerLat: number; centerLon: number; zoom: number } {
  const bounds = computeRouteBounds(points);
  if (!bounds) {
    return { centerLat: 0, centerLon: 0, zoom: 14 };
  }
  const centerLat = (bounds.minLat + bounds.maxLat) / 2;
  const centerLon = (bounds.minLon + bounds.maxLon) / 2;

  const usableW = Math.max(40, width - paddingPx * 2);
  const usableH = Math.max(40, height - paddingPx * 2);

  for (let z = maxZoom; z >= minZoom; z--) {
    const nw = latLonToWorldPx(bounds.maxLat, bounds.minLon, z);
    const se = latLonToWorldPx(bounds.minLat, bounds.maxLon, z);
    const spanX = Math.abs(se.x - nw.x);
    const spanY = Math.abs(se.y - nw.y);
    if (spanX <= usableW && spanY <= usableH) {
      return { centerLat, centerLon, zoom: z };
    }
  }
  return { centerLat, centerLon, zoom: minZoom };
}

/**
 * Ramer-Douglas-Peucker simplification (tolerance in meters) for compact Nostr polylines.
 */
export function simplifyRoutePoints(
  points: RoutePoint[],
  toleranceMeters = 8,
  maxPoints = 220
): RoutePoint[] {
  if (points.length <= 2) return points.slice();

  const perpDistMeters = (p: RoutePoint, a: RoutePoint, b: RoutePoint): number => {
    const dx = (b.lon - a.lon) * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
    const dy = b.lat - a.lat;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return vincentyMeters(p.lat, p.lon, a.lat, a.lon);
    const px = (p.lon - a.lon) * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
    const py = p.lat - a.lat;
    const t = Math.max(0, Math.min(1, (px * dx + py * dy) / lenSq));
    const projLat = a.lat + t * (b.lat - a.lat);
    const projLon = a.lon + t * (b.lon - a.lon);
    return vincentyMeters(p.lat, p.lon, projLat, projLon);
  };

  const rdp = (pts: RoutePoint[], eps: number): RoutePoint[] => {
    if (pts.length <= 2) return pts;
    let maxD = 0;
    let maxIdx = 0;
    const first = pts[0];
    const last = pts[pts.length - 1];
    for (let i = 1; i < pts.length - 1; i++) {
      const d = perpDistMeters(pts[i], first, last);
      if (d > maxD) {
        maxD = d;
        maxIdx = i;
      }
    }
    if (maxD > eps) {
      const left = rdp(pts.slice(0, maxIdx + 1), eps);
      const right = rdp(pts.slice(maxIdx), eps);
      return [...left.slice(0, -1), ...right];
    }
    return [first, last];
  };

  let eps = toleranceMeters;
  let simplified = rdp(points, eps);
  while (simplified.length > maxPoints && eps < 250) {
    eps *= 1.6;
    simplified = rdp(points, eps);
  }
  return simplified;
}

/**
 * Standard Encoded Polyline Algorithm (precision 5, 1e-5 deg ≈ 1.1m).
 */
export function encodePolyline(points: Array<{ lat: number; lon: number }>): string {
  let prevLat = 0;
  let prevLon = 0;
  let out = '';

  const encodeValue = (v: number): string => {
    let val = v < 0 ? ~(v << 1) : v << 1;
    let chunk = '';
    while (val >= 0x20) {
      chunk += String.fromCharCode((0x20 | (val & 0x1f)) + 63);
      val >>= 5;
    }
    chunk += String.fromCharCode(val + 63);
    return chunk;
  };

  for (const pt of points) {
    const lat = Math.round(pt.lat * 1e5);
    const lon = Math.round(pt.lon * 1e5);
    out += encodeValue(lat - prevLat);
    out += encodeValue(lon - prevLon);
    prevLat = lat;
    prevLon = lon;
  }
  return out;
}

export function decodePolyline(encoded: string): Array<{ lat: number; lon: number }> {
  const pts: Array<{ lat: number; lon: number }> = [];
  let index = 0;
  let lat = 0;
  let lon = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let b: number;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && index < encoded.length);
    const dLat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += dLat;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && index < encoded.length);
    const dLon = result & 1 ? ~(result >> 1) : result >> 1;
    lon += dLon;

    pts.push({ lat: lat / 1e5, lon: lon / 1e5 });
  }
  return pts;
}

const GEOHASH_BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz';

/**
 * Standard Geohash encoder (default precision 6 ≈ 1.2 km x 0.6 km cell).
 */
export function encodeGeohash(lat: number, lon: number, precision = 6): string {
  let minLat = -90;
  let maxLat = 90;
  let minLon = -180;
  let maxLon = 180;
  let isEven = true;
  let bit = 0;
  let ch = 0;
  let hash = '';

  while (hash.length < precision) {
    if (isEven) {
      const mid = (minLon + maxLon) / 2;
      if (lon >= mid) {
        ch |= 1 << (4 - bit);
        minLon = mid;
      } else {
        maxLon = mid;
      }
    } else {
      const mid = (minLat + maxLat) / 2;
      if (lat >= mid) {
        ch |= 1 << (4 - bit);
        minLat = mid;
      } else {
        maxLat = mid;
      }
    }
    isEven = !isEven;
    if (bit < 4) {
      bit++;
    } else {
      hash += GEOHASH_BASE32[ch];
      bit = 0;
      ch = 0;
    }
  }
  return hash;
}

/**
 * Compute altitude min/max/avg and a downsampled elevation sparkline profile.
 */
export function computeAltitudeStats(points: RoutePoint[], maxSamples = 48): AltitudeStats {
  const alts = points
    .map((p) => p.alt)
    .filter((a): a is number => typeof a === 'number' && Number.isFinite(a));

  if (alts.length === 0) {
    return { profile: [] };
  }

  let minM = Infinity;
  let maxM = -Infinity;
  let sum = 0;
  for (const a of alts) {
    if (a < minM) minM = a;
    if (a > maxM) maxM = a;
    sum += a;
  }

  const profile: number[] = [];
  if (alts.length <= maxSamples) {
    for (const a of alts) profile.push(Math.round(a));
  } else {
    const step = (alts.length - 1) / (maxSamples - 1);
    for (let i = 0; i < maxSamples; i++) {
      profile.push(Math.round(alts[Math.round(i * step)]));
    }
  }

  return {
    minM: Math.round(minM),
    maxM: Math.round(maxM),
    avgM: Math.round(sum / alts.length),
    profile,
  };
}

/**
 * Default anti-doxxing home/finish privacy zone radius (meters trimmed off both ends).
 */
export const DEFAULT_PRIVACY_ZONE_METERS = 250;

/**
 * Trim the start and finish of a recorded GPS route by `trimMeters` on each end,
 * coarsen coordinate precision to 4 decimal places (~11m), and strip per-point
 * timestamps/speed/accuracy so publishing a map cannot pinpoint the user's home,
 * workplace, or exact arrival time at street corners.
 *
 * Returns an empty array if the route is too short to safely trim both ends.
 */
export function applyRoutePrivacyZone(
  points: RoutePoint[],
  trimMeters = DEFAULT_PRIVACY_ZONE_METERS
): RoutePoint[] {
  if (!points || points.length < 2) return [];
  const safeTrim = Math.max(0, Math.min(2000, trimMeters));

  // Build cumulative distance table along the route
  const cumDist: number[] = new Array(points.length).fill(0);
  for (let i = 1; i < points.length; i++) {
    cumDist[i] =
      cumDist[i - 1] +
      vincentyMeters(points[i - 1].lat, points[i - 1].lon, points[i].lat, points[i].lon);
  }
  const totalDist = cumDist[points.length - 1];

  if (safeTrim > 0 && totalDist <= safeTrim * 2 + 50) {
    // Route is too short to trim start & finish safely without leaking home endpoints
    return [];
  }

  const startCutoff = safeTrim;
  const endCutoff = totalDist - safeTrim;

  const trimmed: RoutePoint[] = [];
  for (let i = 0; i < points.length; i++) {
    if (cumDist[i] >= startCutoff && cumDist[i] <= endCutoff) {
      const p = points[i];
      trimmed.push({
        lat: Number(p.lat.toFixed(4)),
        lon: Number(p.lon.toFixed(4)),
        alt: p.alt !== undefined && Number.isFinite(p.alt) ? Math.round(p.alt) : undefined,
        ts: 0,
      });
    }
  }

  return trimmed.length >= 2 ? trimmed : [];
}

/**
 * Infer workout terrain profile from elevation gain per km and movement discipline.
 */
export function inferTerrain(
  activityType: MovementActivityType | string,
  distanceMeters: number,
  elevationGainMeters: number
): TerrainType {
  const km = Math.max(0.1, distanceMeters / 1000);
  const gainPerKm = Math.max(0, elevationGainMeters) / km;

  if (gainPerKm >= 45) return 'mountain';
  if (
    activityType === 'trail_running' ||
    activityType === 'mtb' ||
    activityType === 'gravel' ||
    activityType === 'hiking' ||
    activityType === 'ski_touring'
  ) {
    return gainPerKm >= 35 ? 'mountain' : 'trail';
  }
  if (gainPerKm >= 22) return 'hilly';
  if (gainPerKm >= 8) return 'rolling';
  return 'flat';
}
