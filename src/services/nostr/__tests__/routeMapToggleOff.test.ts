/**
 * Privacy guarantee: with the route-map toggle OFF, postWorkout() sends exactly one
 * event (kind 1301) to relays and it carries no location data, whatever the input.
 */
const published: { kind: number; tags: string[][]; content: string }[] = [];

jest.mock('@nostr-dev-kit/ndk', () => ({
  NDKEvent: class {
    kind = 0;
    tags: string[][] = [];
    content = '';
    created_at = 0;
    id = '';
    async sign() {
      this.id = `id-${this.kind}`;
    }
    async publish() {
      published.push({ kind: this.kind, tags: this.tags, content: this.content });
      return new Set(['wss://relay.test']);
    }
  },
}));
jest.mock('../GlobalNDKService', () => ({
  GlobalNDKService: {
    getInstance: async () => ({}),
    waitForMinimumConnection: async () => true,
  },
}));
jest.mock('expo-constants', () => ({ expoConfig: { version: '9.9.9' } }));
jest.mock('../../../utils/security', () => ({ securityRateLimiter: { allow: () => true } }));

import { WorkoutPublishingService } from '../workoutPublishingService';
import type { PublishableWorkout } from '../run1301';

const LOCATION_TAGS = ['polyline', 'g', 'bounds', 'altitude_min', 'altitude_max', 'data_points'];
// 45.4642, 9.19 (Milan) — any of these digits in the output means a leak
const route = Array.from({ length: 60 }, (_, i) => ({
  lat: 45.4642 + i * 0.0005,
  lon: 9.19 + i * 0.0005,
  alt: 120 + i,
  ts: 1_700_000_000_000 + i * 5000,
}));
const positions = route.map((p) => ({ latitude: p.lat, longitude: p.lon, timestamp: p.ts }));

const base: PublishableWorkout = {
  id: 'w1',
  userId: 'npub1test',
  type: 'running',
  startTime: '2026-12-19T08:00:00.000Z',
  endTime: '2026-12-19T08:30:00.000Z',
  duration: 1800,
  distance: 5000,
  calories: 350,
  source: 'gps_tracker',
  syncedAt: '2026-12-19T08:30:00.000Z',
  elevationGain: 40,
  altitudeMin: 118,
  altitudeMax: 182,
  terrain: 'hilly',
} as PublishableWorkout;

const signer = {} as any;
const svc = WorkoutPublishingService.getInstance();

const offCases: [string, Partial<PublishableWorkout>][] = [
  ['includeRouteMap false, routePoints present', { includeRouteMap: false, routePoints: route }],
  ['includeRouteMap undefined, routePoints present', { routePoints: route }],
  ['privacy zone off + positions present', { includeRouteMap: false, routePoints: route, positions, privacyZoneEnabled: false }],
  ['truthy non-boolean "true"', { includeRouteMap: 'true' as any, routePoints: route, positions }],
  ['truthy non-boolean 1', { includeRouteMap: 1 as any, routePoints: route, positions }],
  // Exact shape UnifiedWorkoutsTab builds: spread of the stored run (positions kept) + OFF override
  ['history spread shape', { ...({ positions, routePoints: route } as any), routePoints: undefined, includeRouteMap: false }],
];

describe('route map toggle OFF', () => {
  beforeEach(() => {
    published.length = 0;
  });

  test.each(offCases)('%s → only a location-free kind 1301', async (_name, extra) => {
    const result = await svc.postWorkout({ ...base, ...extra } as PublishableWorkout, signer, 'npub');

    expect(result.success).toBe(true);
    expect(result.routeEventId).toBeUndefined();
    expect(published).toHaveLength(1);
    const [evt] = published;
    expect(evt.kind).toBe(1301);
    for (const tag of evt.tags) expect(LOCATION_TAGS).not.toContain(tag[0]);
    const serialized = JSON.stringify(evt);
    expect(serialized).not.toMatch(/45\.46|9\.19|LineString|coordinates/);
  });

  test('sanity: toggle ON does publish the 33301 map (the mock really captures it)', async () => {
    const result = await svc.postWorkout(
      { ...base, includeRouteMap: true, routePoints: route } as PublishableWorkout,
      signer,
      'npub'
    );
    expect(result.routeEventId).toBeDefined();
    expect(published.map((e) => e.kind)).toEqual([1301, 33301]);
    expect(published[0].tags.some((t) => t[0] === 'polyline')).toBe(true);
  });
});
