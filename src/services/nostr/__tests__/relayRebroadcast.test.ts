/**
 * A workout that reached one relay of three is offered to the others until they have it,
 * unless the user takes it back first.
 */
const mockUp = new Set<string>();
const mockSent: { id: string; url: string }[] = [];
const mockStore: Record<string, string> = {};

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (k: string) => mockStore[k] ?? null,
    setItem: async (k: string, v: string) => {
      mockStore[k] = v;
    },
    removeItem: async (k: string) => {
      delete mockStore[k];
    },
  },
}));
jest.mock('@nostr-dev-kit/ndk', () => ({
  NDKRelaySet: { fromRelayUrls: (urls: string[]) => urls },
  NDKEvent: class {
    raw: any;
    constructor(_ndk: unknown, raw: any) {
      this.raw = raw;
    }
    async publish(urls: string[]) {
      const took = urls.filter((u) => mockUp.has(u));
      took.forEach((url) => mockSent.push({ id: this.raw.id, url }));
      if (took.length === 0) throw new Error('Not enough relays received the event');
      return new Set(took.map((url) => ({ url: `${url}/` })));
    }
  },
}));
const A = 'wss://a.test';
const B = 'wss://b.test';
const C = 'wss://c.test';
let mockPool = [A, B, C];
jest.mock('../GlobalNDKService', () => ({
  GlobalNDKService: {
    waitForMinimumConnection: async () => true,
    getInstance: async () => ({ pool: { relays: new Map(mockPool.map((u) => [`${u}/`, {}])) } }),
  },
}));

import {
  PENDING_REBROADCAST_KEY,
  prunePending,
  relayOutcome,
  relayRebroadcast,
  type PendingEntry,
} from '../relayRebroadcast';

const signed = (id: string, kind = 1301) =>
  ({ sig: 'ab', rawEvent: () => ({ id, sig: 'ab', kind, tags: [], content: '', created_at: 1, pubkey: 'f' }) }) as any;
const queue = (): PendingEntry[] => JSON.parse(mockStore[PENDING_REBROADCAST_KEY] ?? '[]');
const pool = [A, B, C].map((u) => `${u}/`);

beforeEach(() => {
  delete mockStore[PENDING_REBROADCAST_KEY];
  mockSent.length = 0;
  mockUp.clear();
  mockPool = [A, B, C];
});

test('counts relays whatever the trailing slash', () => {
  const { delivery, missing } = relayOutcome([{ url: `${A}/` }], [A, `${B}/`, C]);
  expect(delivery).toEqual({ accepted: 1, total: 3 });
  expect(missing).toEqual([B, C]);
});

test('one relay of three: the others get it when they are back', async () => {
  expect(await relayRebroadcast.record('w1', signed('e1'), [{ url: `${A}/` }], pool)).toEqual({ accepted: 1, total: 3 });

  await relayRebroadcast.flush(true); // both still down
  expect(mockSent).toEqual([]);
  expect(queue()[0]).toMatchObject({ relays: [B, C], attempts: 1 });

  mockUp.add(B);
  await relayRebroadcast.flush(true);
  expect(mockSent).toEqual([{ id: 'e1', url: B }]);
  expect(queue()[0].relays).toEqual([C]);

  mockUp.add(C);
  await relayRebroadcast.flush(true);
  expect(queue()).toEqual([]);
});

test('nothing is queued when every relay has it, or when none has', async () => {
  await relayRebroadcast.record('w1', signed('e1'), [A, B, C].map((url) => ({ url })), pool);
  await relayRebroadcast.record('w2', signed('e2'), [], pool);
  expect(queue()).toEqual([]);
});

test('taking the map back stops its delivery but not that of the removal', async () => {
  await relayRebroadcast.record('w1', signed('map', 33301), [{ url: A }], pool);
  await relayRebroadcast.record('w2', signed('other'), [{ url: A }], pool);
  await relayRebroadcast.cancel('w1');
  await relayRebroadcast.record('w1', signed('del', 5), [{ url: A }], pool, true);
  await relayRebroadcast.cancel('w1'); // the run is deleted afterwards
  mockUp.add(B);
  await relayRebroadcast.flush(true);
  expect(mockSent.map((s) => s.id)).toEqual(['other', 'del']);
});

test('a relay the user has removed gets nothing more', async () => {
  await relayRebroadcast.record('w1', signed('e1'), [{ url: A }], pool);
  mockPool = [A, B];
  mockUp.add(B).add(C);
  await relayRebroadcast.flush(true);
  expect(mockSent).toEqual([{ id: 'e1', url: B }]);
  expect(queue()).toEqual([]);
});

test('the queue is bounded, and a broken one is ignored', async () => {
  const entry = (i: number, over: Partial<PendingEntry> = {}): PendingEntry =>
    ({ workoutId: `w${i}`, event: { id: `e${i}`, sig: 's' } as any, relays: [B], addedAt: 1000, attempts: 0, ...over });
  expect(prunePending(Array.from({ length: 50 }, (_, i) => entry(i)), 2000)).toHaveLength(30);
  expect(prunePending([entry(1, { attempts: 40 }), entry(2, { relays: [] })], 2000)).toEqual([]);
  expect(prunePending([entry(1)], 1000 + 8 * 24 * 3600 * 1000)).toEqual([]);

  mockStore[PENDING_REBROADCAST_KEY] = '{not json';
  await relayRebroadcast.flush(true);
  mockStore[PENDING_REBROADCAST_KEY] = JSON.stringify([{ workoutId: 1 }, null, 'x']);
  await relayRebroadcast.flush(true);
  expect(mockSent).toEqual([]);
});
