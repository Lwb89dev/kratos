import { EventEmitter } from 'events';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  LEADERBOARD_RUNNING_TAGS,
  NostrLeaderboardService,
} from '../NostrLeaderboardService';
import { GlobalNDKService } from '../../nostr/GlobalNDKService';
import LocalWorkoutStorageService from '../../fitness/LocalWorkoutStorageService';
import unifiedCache from '../../cache/UnifiedNostrCache';
import { startOfWeekSeconds } from '../bestEfforts';
import { securityRateLimiter } from '../../../utils/security';

jest.mock('../../nostr/GlobalNDKService', () => ({
  GlobalNDKService: {
    getInstance: jest.fn(),
  },
}));

jest.mock('../../fitness/LocalWorkoutStorageService', () => ({
  __esModule: true,
  default: {
    getAllWorkouts: jest.fn(),
  },
}));

jest.mock('../../cache/UnifiedNostrCache', () => ({
  __esModule: true,
  default: {
    getCachedAsync: jest.fn(),
    set: jest.fn(),
  },
}));

function makeSignedMockEvent(overrides: {
  id: string;
  pubkey: string;
  created_at: number;
  tags: string[][];
  content?: string;
}) {
  return {
    id: overrides.id,
    pubkey: overrides.pubkey,
    created_at: overrides.created_at,
    tags: overrides.tags,
    content: overrides.content ?? '',
    verifySignature: () => true,
  };
}

describe('NostrLeaderboardService relay query & own-run recovery', () => {
  const myHex = 'a'.repeat(64);
  const otherHex = 'b'.repeat(64);

  beforeEach(() => {
    jest.clearAllMocks();
    securityRateLimiter.reset('leaderboard_refresh');
    (LocalWorkoutStorageService.getAllWorkouts as jest.Mock).mockResolvedValue([]);
    (unifiedCache.getCachedAsync as jest.Mock).mockResolvedValue(null);
    (unifiedCache.set as jest.Mock).mockResolvedValue(undefined);
  });

  test('queries running-only #t tags (no RUNSTR) and fetches own author runs so 5K/10K are never evicted', async () => {
    const weekStart = startOfWeekSeconds();
    const runTimestamp = weekStart + 3600;
    await AsyncStorage.setItem('@runstr:hex_pubkey', myHex);

    const seenFilters: any[] = [];
    const own10kEvent = makeSignedMockEvent({
      id: '1'.repeat(64),
      pubkey: myHex,
      created_at: runTimestamp,
      tags: [
        ['d', 'own-run-10k'],
        ['exercise', 'running'],
        ['distance', '10.2', 'km'],
        ['duration', '00:51:00'],
        ['source', 'RUNSTR'],
      ],
    });
    const other5kEvent = makeSignedMockEvent({
      id: '2'.repeat(64),
      pubkey: otherHex,
      created_at: runTimestamp + 60,
      tags: [
        ['d', 'other-run-5k'],
        ['exercise', 'running'],
        ['t', 'Running'],
        ['distance', '5.0', 'km'],
        ['duration', '00:22:00'],
      ],
    });

    const relayObj = { url: 'wss://relay.damus.io' };
    const mockNdk = {
      debug: { extend: jest.fn(() => jest.fn()) },
      pool: {
        relays: new Map([['wss://relay.damus.io', relayObj]]),
        getRelay: jest.fn(() => relayObj),
        useTemporaryRelay: jest.fn(() => relayObj),
      },
      subscribe: jest.fn((filter: any) => {
        seenFilters.push(filter);
        const sub = new EventEmitter() as EventEmitter & { stop: jest.Mock };
        sub.stop = jest.fn();
        setImmediate(() => {
          if (filter.kinds?.includes(1301) && filter['#t']) {
            // Simulate global #t query NOT returning the user's own run
            sub.emit('event', other5kEvent);
          } else if (filter.kinds?.includes(1301) && filter.authors?.includes(myHex)) {
            // Dedicated author query returns the user's 10.2 km run
            sub.emit('event', own10kEvent);
          }
          sub.emit('eose');
        });
        return sub;
      }),
    };

    (GlobalNDKService.getInstance as jest.Mock).mockResolvedValue(mockNdk);

    const board = await NostrLeaderboardService.refresh();

    // Verify global #t filter excludes 'RUNSTR'
    const tagFilter = seenFilters.find((f) => f.kinds?.includes(1301) && f['#t']);
    expect(tagFilter).toBeDefined();
    expect(tagFilter['#t']).toEqual([...LEADERBOARD_RUNNING_TAGS]);
    expect(tagFilter['#t'].map((t: string) => t.toLowerCase())).not.toContain('runstr');

    // Verify dedicated self-author query ran
    const ownFilter = seenFilters.find(
      (f) => f.kinds?.includes(1301) && Array.isArray(f.authors) && f.authors.includes(myHex)
    );
    expect(ownFilter).toBeDefined();

    // User's 10.2 km run must populate BOTH 5K and 10K Arena boards
    const board5k = board.boards.find((b) => b.key === '5k');
    const board10k = board.boards.find((b) => b.key === '10k');
    expect(board5k?.entries).toHaveLength(2);
    expect(board10k?.entries).toHaveLength(1);
    expect(board10k?.entries[0].seconds).toBe(3000); // 50:00 for 10K
  });

  test('fast empty relay EOSE does not prematurely cut off a slower relay with data', async () => {
    const weekStart = startOfWeekSeconds();
    const runTimestamp = weekStart + 7200;
    await AsyncStorage.setItem('@runstr:hex_pubkey', myHex);

    const own10kEvent = makeSignedMockEvent({
      id: '3'.repeat(64),
      pubkey: myHex,
      created_at: runTimestamp,
      tags: [
        ['d', 'slow-relay-10k'],
        ['exercise', 'running'],
        ['t', 'Running'],
        ['distance', '10.0', 'km'],
        ['duration', '00:48:00'],
      ],
    });

    const relayFast = { url: 'wss://fast-empty.example' };
    const relaySlow = { url: 'wss://slow-with-data.example' };
    const relays = new Map([
      [relayFast.url, relayFast],
      [relaySlow.url, relaySlow],
    ]);

    const mockNdk = {
      debug: { extend: jest.fn(() => jest.fn()) },
      pool: {
        relays,
        getRelay: jest.fn((u: string) => relays.get(u)),
        useTemporaryRelay: jest.fn((u: string) => relays.get(u) ?? { url: u }),
      },
      subscribe: jest.fn((filter: any, opts: any) => {
        const sub = new EventEmitter() as EventEmitter & { stop: jest.Mock };
        sub.stop = jest.fn();
        const relayUrl = [...(opts?.relaySet?.relays ?? [])][0]?.url;
        if (relayUrl === relayFast.url) {
          // Fast relay immediately sends EOSE with 0 events
          setImmediate(() => sub.emit('eose'));
        } else if (filter.kinds?.includes(1301) && filter['#t']) {
          // Slower relay delivers after 800ms (> 600ms GRACE_MS)
          setTimeout(() => {
            sub.emit('event', own10kEvent);
            sub.emit('eose');
          }, 800);
        } else {
          setImmediate(() => sub.emit('eose'));
        }
        return sub;
      }),
    };

    (GlobalNDKService.getInstance as jest.Mock).mockResolvedValue(mockNdk);

    const board = await NostrLeaderboardService.refresh();
    const board10k = board.boards.find((b) => b.key === '10k');
    expect(board10k?.entries).toHaveLength(1);
    expect(board10k?.entries[0].seconds).toBe(2880);
  });
});
