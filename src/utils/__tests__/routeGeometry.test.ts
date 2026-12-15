import {
  applyRoutePrivacyZone,
  computeAltitudeStats,
  computeFitViewport,
  decodePolyline,
  encodeGeohash,
  encodePolyline,
  inferTerrain,
  latLonToWorldPx,
  simplifyRoutePoints,
  vincentyMeters,
  worldPxToLatLon,
  type RoutePoint,
} from '../routeGeometry';
import {
  buildRouteMapEvent33301,
  buildRun1301,
  KRATOS_ROUTE_MAP_KIND,
  type PublishableWorkout,
} from '../../services/nostr/run1301';
import { localToWorkout } from '../unifiedWorkoutMerge';
import type { LocalWorkout } from '../../services/fitness/LocalWorkoutStorageService';

const SAMPLE_ROUTE: RoutePoint[] = [
  { lat: 45.4642, lon: 9.19, alt: 120, ts: 1700000000000 },
  { lat: 45.4652, lon: 9.1912, alt: 132, ts: 1700000030000 },
  { lat: 45.4665, lon: 9.193, alt: 148, ts: 1700000060000 },
  { lat: 45.468, lon: 9.1945, alt: 141, ts: 1700000090000 },
];

// ~2.2 km route so 250m start & finish Home Privacy Zone trimming leaves a clean middle segment
const LONG_ROUTE: RoutePoint[] = Array.from({ length: 24 }, (_, i) => ({
  lat: 45.4642 + i * 0.0008,
  lon: 9.19 + i * 0.0004,
  alt: 120 + i * 5,
  ts: 1700000000000 + i * 15_000,
}));

describe('Kratos 2D Route Geometry & Privacy Nostr Publishing', () => {
  test('vincentyMeters computes accurate WGS-84 distance', () => {
    // ~1 degree latitude near Milan is ~111.13 km
    const d = vincentyMeters(45.0, 9.0, 46.0, 9.0);
    expect(d).toBeGreaterThan(111_000);
    expect(d).toBeLessThan(111_300);
    expect(vincentyMeters(45.4642, 9.19, 45.4642, 9.19)).toBe(0);
  });

  test('polyline encode/decode round-trip preserves coordinates within ~1m', () => {
    const encoded = encodePolyline(SAMPLE_ROUTE);
    const decoded = decodePolyline(encoded);
    expect(decoded).toHaveLength(SAMPLE_ROUTE.length);
    for (let i = 0; i < SAMPLE_ROUTE.length; i++) {
      expect(decoded[i].lat).toBeCloseTo(SAMPLE_ROUTE[i].lat, 4);
      expect(decoded[i].lon).toBeCloseTo(SAMPLE_ROUTE[i].lon, 4);
    }
  });

  test('encodeGeohash and computeFitViewport produce valid spatial outputs', () => {
    const hash = encodeGeohash(45.4642, 9.19, 6);
    expect(hash).toHaveLength(6);
    expect(hash.startsWith('u0nd')).toBe(true);

    const vp = computeFitViewport(SAMPLE_ROUTE, 320, 200);
    expect(vp.zoom).toBeGreaterThanOrEqual(4);
    expect(vp.zoom).toBeLessThanOrEqual(17);
    expect(vp.centerLat).toBeGreaterThan(45.46);
    expect(vp.centerLon).toBeGreaterThan(9.18);
  });

  test('simplifyRoutePoints preserves start and end while reducing collinear points', () => {
    const straight: RoutePoint[] = Array.from({ length: 20 }, (_, i) => ({
      lat: 45.0 + i * 0.0005,
      lon: 9.0,
      ts: 1700000000000 + i * 1000,
    }));
    const simplified = simplifyRoutePoints(straight, 5);
    expect(simplified.length).toBe(2);
    expect(simplified[0].lat).toBe(straight[0].lat);
    expect(simplified[1].lat).toBe(straight[straight.length - 1].lat);
  });

  test('altitude stats and terrain inference classify routes accurately', () => {
    const stats = computeAltitudeStats(SAMPLE_ROUTE);
    expect(stats.minM).toBe(120);
    expect(stats.maxM).toBe(148);
    expect(stats.profile.length).toBe(4);

    expect(inferTerrain('running', 10000, 30)).toBe('flat');
    expect(inferTerrain('running', 10000, 150)).toBe('rolling');
    expect(inferTerrain('running', 10000, 300)).toBe('hilly');
    expect(inferTerrain('running', 10000, 600)).toBe('mountain');
    expect(inferTerrain('trail_running', 10000, 200)).toBe('trail');
  });

  test('includeRouteMap=true applies 250m Home Privacy Zone by default and builds trimmed kind 33301 GeoJSON map', () => {
    const workout: PublishableWorkout = {
      id: 'kratos_run_42',
      userId: 'npub1test',
      type: 'trail_running',
      startTime: '2026-12-15T10:00:00Z',
      endTime: '2026-12-15T10:45:00Z',
      duration: 2700,
      distance: 8500,
      calories: 640,
      source: 'gps_tracker',
      syncedAt: '2026-12-15T10:45:00Z',
      elevationGain: 420,
      elevationLoss: 410,
      altitudeMin: 120,
      altitudeMax: 540,
      terrain: 'mountain',
      routePoints: LONG_ROUTE,
      includeRouteMap: true,
    };

    const note1301 = buildRun1301(workout, '2.0.0');
    const tagMap = new Map(note1301.tags.map((t) => [t[0], t.slice(1)]));
    expect(tagMap.get('polyline')?.[0]).toBeTruthy();
    // Privacy Zone ON by default -> coarse precision-5 geohash (~4.9 km)
    expect(tagMap.get('g')?.[0]).toHaveLength(5);
    expect(tagMap.get('bounds')).toHaveLength(4);
    expect(tagMap.get('terrain')).toEqual(['mountain']);
    expect(tagMap.get('altitude_min')).toEqual(['120', 'm']);
    expect(tagMap.get('altitude_max')).toEqual(['540', 'm']);

    const mapEvent = buildRouteMapEvent33301(workout, 'evt1301id', '2.0.0');
    expect(mapEvent).not.toBeNull();
    expect(mapEvent!.kind).toBe(KRATOS_ROUTE_MAP_KIND);
    const geo = JSON.parse(mapEvent!.content);
    expect(geo.type).toBe('Feature');
    expect(geo.geometry.type).toBe('LineString');
    expect(geo.geometry.coordinates.length).toBeGreaterThanOrEqual(2);
    // Home start & finish coordinates MUST be trimmed off (>= 250m away from raw endpoints)
    const firstPub = geo.geometry.coordinates[0];
    const lastPub = geo.geometry.coordinates[geo.geometry.coordinates.length - 1];
    expect(vincentyMeters(LONG_ROUTE[0].lat, LONG_ROUTE[0].lon, firstPub[1], firstPub[0])).toBeGreaterThanOrEqual(240);
    expect(
      vincentyMeters(
        LONG_ROUTE[LONG_ROUTE.length - 1].lat,
        LONG_ROUTE[LONG_ROUTE.length - 1].lon,
        lastPub[1],
        lastPub[0]
      )
    ).toBeGreaterThanOrEqual(240);
    expect(geo.properties.terrain).toBe('mountain');
    expect(geo.properties.calories).toBe(640);
  });

  test('Home Privacy Zone refuses to expose endpoints on short routes (< 550m)', () => {
    const trimmedShort = applyRoutePrivacyZone(SAMPLE_ROUTE, 250);
    expect(trimmedShort).toEqual([]);

    const shortWorkout: PublishableWorkout = {
      id: 'kratos_short_home_run',
      userId: 'npub1test',
      type: 'running',
      startTime: '2026-12-15T10:00:00Z',
      endTime: '2026-12-15T10:05:00Z',
      duration: 300,
      distance: 450,
      calories: 40,
      source: 'gps_tracker',
      syncedAt: '2026-12-15T10:05:00Z',
      routePoints: SAMPLE_ROUTE,
      includeRouteMap: true,
    };
    const note = buildRun1301(shortWorkout, '2.0.0');
    const tagNames = new Set(note.tags.map((t) => t[0]));
    expect(tagNames.has('polyline')).toBe(false);
    expect(tagNames.has('g')).toBe(false);
    expect(buildRouteMapEvent33301(shortWorkout, 'evt1', '2.0.0')).toBeNull();
  });

  test('includeRouteMap=false strips ALL coordinates, absolute altitude ASL, and skips kind 33301 completely', () => {
    const workout: PublishableWorkout = {
      id: 'kratos_run_private',
      userId: 'npub1test',
      type: 'running',
      startTime: '2026-12-15T10:00:00Z',
      endTime: '2026-12-15T10:30:00Z',
      duration: 1800,
      distance: 5200,
      calories: 390,
      source: 'gps_tracker',
      syncedAt: '2026-12-15T10:30:00Z',
      elevationGain: 45,
      elevationLoss: 42,
      altitudeMin: 110,
      altitudeMax: 155,
      terrain: 'rolling',
      routePoints: LONG_ROUTE,
      includeRouteMap: false,
    };

    const note1301 = buildRun1301(workout, '2.0.0');
    const tagNames = new Set(note1301.tags.map((t) => t[0]));
    expect(tagNames.has('distance')).toBe(true);
    expect(tagNames.has('terrain')).toBe(true);
    expect(tagNames.has('calories')).toBe(true);
    expect(tagNames.has('elevation_gain')).toBe(true);
    expect(tagNames.has('polyline')).toBe(false);
    expect(tagNames.has('g')).toBe(false);
    expect(tagNames.has('bounds')).toBe(false);
    expect(tagNames.has('altitude_min')).toBe(false);
    expect(tagNames.has('altitude_max')).toBe(false);

    const mapEvent = buildRouteMapEvent33301(workout, 'evt1301id', '2.0.0');
    expect(mapEvent).toBeNull();
  });

  test('localToWorkout preserves routePoints, elevationProfile, altitude and terrain for History', () => {
    const local: LocalWorkout = {
      id: 'local_route_1',
      type: 'trail_running',
      startTime: '2026-12-15T09:00:00Z',
      endTime: '2026-12-15T09:45:00Z',
      duration: 2700,
      distance: 8100,
      calories: 620,
      pace: 333,
      elevation: 380,
      elevationLoss: 375,
      altitudeMin: 120,
      altitudeMax: 500,
      altitudeAvg: 310,
      elevationProfile: [120, 240, 500, 310, 125],
      terrain: 'mountain',
      routePoints: SAMPLE_ROUTE,
      routeNostrEventId: 'evt33301abc',
      source: 'gps_tracker',
      createdAt: '2026-12-15T09:45:00Z',
      syncedToNostr: true,
      nostrEventId: 'evt1301abc',
    };

    const merged = localToWorkout(local, 'npub1tester');
    expect(merged.routePoints).toHaveLength(SAMPLE_ROUTE.length);
    expect(merged.elevationProfile).toEqual([120, 240, 500, 310, 125]);
    expect(merged.altitudeMin).toBe(120);
    expect(merged.altitudeMax).toBe(500);
    expect(merged.terrain).toBe('mountain');
    expect(merged.routeNostrEventId).toBe('evt33301abc');
    expect(merged.pace).toBe(333);
  });

  test('computeFitViewport handles identical-coordinate routes safely', () => {
    const stationary: RoutePoint[] = [
      { lat: 45.4642, lon: 9.19, ts: 1700000000000 },
      { lat: 45.4642, lon: 9.19, ts: 1700000010000 },
    ];
    const vp = computeFitViewport(stationary, 320, 200);
    expect(vp.zoom).toBe(17);
    expect(vp.centerLat).toBeCloseTo(45.4642, 5);
    expect(vp.centerLon).toBeCloseTo(9.19, 5);
  });

  test('worldPxToLatLon accurately inverts latLonToWorldPx for map swipe panning', () => {
    const px = latLonToWorldPx(45.4642, 9.19, 15, 256);
    const back = worldPxToLatLon(px.x, px.y, 15, 256);
    expect(back.lat).toBeCloseTo(45.4642, 5);
    expect(back.lon).toBeCloseTo(9.19, 5);
  });
});
