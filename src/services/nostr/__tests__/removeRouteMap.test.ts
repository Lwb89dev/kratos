/**
 * removeRouteMapFromNostr: overwrite + NIP-09 delete the map, repost a location-free 1301.
 */
const mockSent: { kind: number; tags: string[][]; content: string; created_at: number }[] = [];
let mockFailKinds = new Set<number>();
const mockStore: Record<string, any> = {};
const mockUnmarked: string[] = [];

jest.mock('@nostr-dev-kit/ndk', () => ({
  NDKEvent: class {
    kind = 0;
    tags: string[][] = [];
    content = '';
    created_at = 0;
    id = '';
    async sign() {
      this.id = `new-${this.kind}`;
    }
    async publish() {
      if (mockFailKinds.has(this.kind)) return new Set();
      mockSent.push({ kind: this.kind, tags: this.tags, content: this.content, created_at: this.created_at });
      return new Set(['wss://relay.test']);
    }
  },
}));
jest.mock('../GlobalNDKService', () => ({
  GlobalNDKService: { getInstance: async () => ({}), waitForMinimumConnection: async () => true },
}));
jest.mock('expo-constants', () => ({ expoConfig: { version: '9.9.9' } }));
jest.mock('../../auth/UnifiedSigningService', () => ({
  UnifiedSigningService: {
    getInstance: () => ({ getSigner: async () => ({ user: async () => ({ pubkey: 'f'.repeat(64) }) }) }),
  },
}));
jest.mock('../../backup/AutoBackupService', () => ({
  AutoBackupService: { getInstance: () => ({ scheduleBackup: jest.fn() }) },
}));
jest.mock('../../fitness/WorkoutStatusTracker', () => ({
  __esModule: true,
  default: {
    markAsPosted: async () => {},
    unmarkPosted: async (id: string) => {
      mockUnmarked.push(id);
    },
  },
}));
jest.mock('../../fitness/LocalWorkoutStorageService', () => ({
  __esModule: true,
  default: {
    getWorkoutById: async (id: string) => mockStore[id] ?? null,
    updateWorkoutFields: async (id: string, patch: object) => Object.assign(mockStore[id], patch),
    markAsSynced: async (id: string, eventId: string, routeId?: string, shared?: boolean) =>
      Object.assign(mockStore[id], { syncedToNostr: true, nostrEventId: eventId, routeMapShared: shared }),
  },
}));

import { removeRouteMapFromNostr } from '../removeRouteMap';
import { mapMayBeOnNostr } from '../routeMapRemoval';

const LOCATION_TAGS = ['polyline', 'g', 'bounds', 'altitude_min', 'altitude_max', 'data_points'];
const PUBKEY = 'f'.repeat(64);

const seed = () => {
  mockStore.w1 = {
    id: 'w1',
    type: 'running',
    startTime: '2026-12-19T08:00:00.000Z',
    endTime: '2026-12-19T08:30:00.000Z',
    duration: 1800,
    distance: 5000,
    source: 'gps_tracker',
    altitudeMin: 118,
    altitudeMax: 182,
    syncedToNostr: true,
    nostrEventId: 'old-1301',
    routeNostrEventId: 'old-33301',
    routeMapShared: true,
    routePoints: Array.from({ length: 50 }, (_, i) => ({ lat: 45.4642 + i * 0.0005, lon: 9.19, ts: i })),
  };
};

beforeEach(() => {
  mockSent.length = 0;
  mockUnmarked.length = 0;
  mockFailKinds = new Set();
  seed();
});

test('sends tombstone, then deletion, then a location-free 1301', async () => {
  const result = await removeRouteMapFromNostr('w1');

  expect(result).toEqual({ status: 'removed', eventId: 'new-1301' });
  expect(mockSent.map((e) => e.kind)).toEqual([33301, 5, 1301]);

  const [tombstone, deletion, repost] = mockSent;
  expect(tombstone.tags).toContainEqual(['d', 'route:w1']);
  expect(tombstone.content).toBe('');
  expect(deletion.tags).toEqual(
    expect.arrayContaining([
      ['e', 'old-1301'],
      ['e', 'old-33301'],
      ['a', `33301:${PUBKEY}:route:w1`],
      ['k', '1301'],
      ['k', '33301'],
    ])
  );
  for (const tag of repost.tags) expect(LOCATION_TAGS).not.toContain(tag[0]);
  expect(JSON.stringify(mockSent)).not.toMatch(/45\.46|9\.19/);

  expect(mockStore.w1).toMatchObject({ nostrEventId: 'new-1301', routeMapShared: false, routeNostrEventId: undefined });
  expect(mapMayBeOnNostr(mockStore.w1, true)).toBe(false);
});

test('deletion reaching no relay changes nothing locally and reposts nothing', async () => {
  mockFailKinds = new Set([5]);
  const result = await removeRouteMapFromNostr('w1');

  expect(result.status).toBe('failed');
  expect(mockSent.some((e) => e.kind === 1301)).toBe(false);
  expect(mockStore.w1).toMatchObject({ nostrEventId: 'old-1301', routeMapShared: true, routeNostrEventId: 'old-33301' });
});

test('failed repost leaves the run marked as not on Nostr', async () => {
  mockFailKinds = new Set([1301]);
  const result = await removeRouteMapFromNostr('w1');

  expect(result.status).toBe('removedNotReposted');
  expect(mockStore.w1).toMatchObject({ syncedToNostr: false, nostrEventId: undefined, routeMapShared: false });
  expect(mockUnmarked).toEqual(['w1']);
});

test('mapMayBeOnNostr: shown only where a map may have been published', () => {
  const route = [{}, {}];
  expect(mapMayBeOnNostr({ routeMapShared: true }, true)).toBe(true);
  expect(mapMayBeOnNostr({ routeNostrEventId: 'x' }, true)).toBe(true);
  expect(mapMayBeOnNostr({ routeMapShared: false, routePoints: route }, true)).toBe(false);
  expect(mapMayBeOnNostr({ routePoints: route }, true)).toBe(true); // older build, unknown
  expect(mapMayBeOnNostr({ routePoints: route }, false)).toBe(false);
});
