import { parse1301Event } from '../../fitness/parse1301';
import { buildRun1301 } from '../../nostr/run1301';
import { isRunningLeaderboardWorkout } from '../../../utils/isRunningWorkout';
import { isDuplicateWorkout } from '../../../utils/workoutDedup';
import { mergeProfileMetadata } from '../../../utils/profileValidation';
import {
  LEADERBOARD_RUNNING_TAGS,
  mergeLeaderboardRuns,
} from '../NostrLeaderboardService';
import { bestEffortSeconds, rankRace, RACES, splitLengthMeters } from '../bestEfforts';

describe('RUNSTR <-> Kratos Full Interoperability Suite', () => {
  test('Kratos -> RUNSTR: marathon/trail_running also emit #t Running and gravel/mtb also emit #t Cycling', () => {
    const trail = buildRun1301(
      {
        id: 'trail-1',
        userId: 'npub1test',
        type: 'trail_running',
        source: 'gps_tracker',
        startTime: '2026-10-10T08:00:00Z',
        endTime: '2026-10-10T09:00:00Z',
        duration: 3600,
        distance: 10_000,
        syncedAt: '2026-10-10T09:00:00Z',
      },
      '0.2.0'
    );
    const trailTags = trail.tags.filter((t) => t[0] === 't').map((t) => t[1]);
    expect(trailTags).toContain('TrailRunning');
    expect(trailTags).toContain('Running');

    const mtb = buildRun1301(
      {
        id: 'mtb-1',
        userId: 'npub1test',
        type: 'mtb',
        source: 'gps_tracker',
        startTime: '2026-10-10T08:00:00Z',
        endTime: '2026-10-10T09:30:00Z',
        duration: 5400,
        distance: 25_000,
        syncedAt: '2026-10-10T09:30:00Z',
      },
      '0.2.0'
    );
    const mtbTags = mtb.tags.filter((t) => t[0] === 't').map((t) => t[1]);
    expect(mtbTags).toContain('MTB');
    expect(mtbTags).toContain('Cycling');
  });

  test('RUNSTR -> Kratos: parses imperial avg_pace (min/mi -> sec/km), mph -> km/h, comma decimals, content notes, and out-of-order splits', () => {
    const runstrEvent = parse1301Event({
      id: '1'.repeat(64),
      pubkey: '2'.repeat(64),
      created_at: 1_760_000_000,
      content: 'Morning tempo run from RUNSTR \u202Eclean',
      tags: [
        ['d', 'runstr-legacy-1'],
        ['t', 'Running'],
        ['distance', '3,11', 'MI'],
        ['duration', '00:24:53'],
        ['avg_pace', '08:00', 'min/mi'],
        ['avg_speed', '7.5', 'mph'],
        ['max_speed', '10.0', 'mph'],
        ['steps', '4800'],
        ['terrain', 'hilly'],
        ['source', 'RUNSTR'],
        // Intentionally out-of-order splits from relays
        ['split', '2', '00:10:00'],
        ['split', '1', '00:04:55'],
      ],
    });

    expect(runstrEvent.type).toBe('running');
    expect(runstrEvent.dataSource).toBe('RUNSTR');
    expect(runstrEvent.distance).toBeCloseTo(3.11 * 1609.344, 1);
    expect(runstrEvent.duration).toBe(1493);
    // 8:00 min/mi = 480s / 1.609344 = ~298 sec/km
    expect(runstrEvent.pace).toBe(298);
    expect(runstrEvent.speed).toBeCloseTo(7.5 * 1.609344, 1);
    expect(runstrEvent.maxSpeed).toBeCloseTo(10.0 * 1.609344, 1);
    expect(runstrEvent.steps).toBe(4800);
    expect(runstrEvent.terrain).toBe('hilly');
    expect(runstrEvent.notes).toBe('Morning tempo run from RUNSTR clean');
    // Out-of-order splits sorted before delta calculation: split 1 = 295s, split 2 = 305s
    expect(runstrEvent.splits?.map((s) => ({ n: s.number, dt: s.splitTime }))).toEqual([
      { n: 1, dt: 295 },
      { n: 2, dt: 305 },
    ]);
  });

  test('parse1301Event preserves all Kratos sports and spellboundos source', () => {
    const skialp = parse1301Event({
      id: '3'.repeat(64),
      pubkey: '2'.repeat(64),
      created_at: 1_760_000_000,
      tags: [
        ['exercise', 'ski_touring'],
        ['distance', '14.5', 'km'],
        ['duration', '02:15:00'],
        ['source', 'spellboundos'],
      ],
    });
    expect(skialp.type).toBe('ski_touring');
    expect(skialp.dataSource).toBe('spellboundos');
    expect(skialp.distance).toBe(14_500);
  });

  test('isRunningLeaderboardWorkout accepts RUNSTR + Kratos foot-runs and rejects bikes/skis', () => {
    expect(isRunningLeaderboardWorkout({ type: 'run' })).toBe(true);
    expect(isRunningLeaderboardWorkout({ type: 'running' })).toBe(true);
    expect(isRunningLeaderboardWorkout({ type: 'marathon' })).toBe(true);
    expect(isRunningLeaderboardWorkout({ type: 'trail_running' })).toBe(true);
    expect(isRunningLeaderboardWorkout({ type: 'half_marathon' })).toBe(true);

    expect(isRunningLeaderboardWorkout({ type: 'cycling' })).toBe(false);
    expect(isRunningLeaderboardWorkout({ type: 'gravel' })).toBe(false);
    expect(isRunningLeaderboardWorkout({ type: 'mtb' })).toBe(false);
    expect(isRunningLeaderboardWorkout({ type: 'walking' })).toBe(false);
    expect(isRunningLeaderboardWorkout({ type: 'hiking' })).toBe(false);
    expect(isRunningLeaderboardWorkout({ type: 'ski_touring' })).toBe(false);
  });

  test('bestEfforts handles RUNSTR mile splits and guards against corrupted truncated splits', () => {
    // Valid RUNSTR imperial 5K (~3.15 mi = 5070m, 3 mile splits -> ratio 1690 -> mile splits)
    expect(splitLengthMeters(5070, 3)).toBeCloseTo(1609.344, 2);

    // Corrupted 10K run that only recorded 2 splits (ratio = 5000 > 2200) -> treated as km, NOT miles!
    expect(splitLengthMeters(10_000, 2)).toBe(1000);
    const effort = bestEffortSeconds(
      {
        pubkey: 'a'.repeat(64),
        distanceMeters: 10_000,
        durationSeconds: 3000, // 5:00/km
        splits: [
          { number: 1, elapsedTime: 300 },
          { number: 2, elapsedTime: 600 },
        ],
      },
      5000
    );
    expect(effort).toBe(1500); // True 25:00 5K pace, NOT fake 15:30!
  });

  test('workoutDedup matches RUNSTR legacy type aliases against Kratos canonical types', () => {
    expect(
      isDuplicateWorkout(
        [{ type: 'run', startTime: '2026-10-01T07:00:00Z', duration: 1800 }],
        { type: 'running', startTime: '2026-10-01T07:00:20Z', duration: 1802 }
      )
    ).toBe(true);

    expect(
      isDuplicateWorkout(
        [{ type: 'bike', startTime: '2026-10-01T07:00:00Z', duration: 3600 }],
        { type: 'cycling', startTime: '2026-10-01T07:00:10Z', duration: 3600 }
      )
    ).toBe(true);
  });

  test('mergeLeaderboardRuns deduplicates relay + local copies without losing distinct runs', () => {
    const pubkey = 'a'.repeat(64);
    const relayRuns = [
      {
        pubkey,
        eventId: 'e'.repeat(64),
        startSeconds: 1_760_000_000,
        distanceMeters: 5_100,
        durationSeconds: 1200,
      },
    ];
    const localRuns = [
      {
        pubkey,
        startSeconds: 1_760_000_015,
        distanceMeters: 5_100,
        durationSeconds: 1202,
      },
      {
        pubkey,
        startSeconds: 1_760_086_400,
        distanceMeters: 5_050,
        durationSeconds: 1120,
      },
    ];

    const merged = mergeLeaderboardRuns(relayRuns, localRuns);
    expect(merged).toHaveLength(2);

    const ranked5k = rankRace(merged, RACES[0]);
    expect(ranked5k).toHaveLength(1);
    expect(ranked5k[0].seconds).toBe(Math.round((1120 / 5050) * 5000));
  });

  test('LEADERBOARD_RUNNING_TAGS excludes generic RUNSTR tag that floods relay limit', () => {
    expect(LEADERBOARD_RUNNING_TAGS).toContain('Running');
    expect(LEADERBOARD_RUNNING_TAGS).toContain('running');
    expect(LEADERBOARD_RUNNING_TAGS).toContain('Marathon');
    expect(LEADERBOARD_RUNNING_TAGS).toContain('TrailRunning');
    expect(LEADERBOARD_RUNNING_TAGS.map((t) => t.toLowerCase())).not.toContain('runstr');
  });

  test('mergeProfileMetadata preserves RUNSTR/third-party kind 0 fields non-destructively', () => {
    const existing = {
      name: 'OldName',
      lud06: 'lnurl1legacy',
      pronouns: 'warrior',
      custom_runstr_club: 'sparta',
      nip05: 'athlete@nostr.example',
    };

    const merged = mergeProfileMetadata(existing, {
      name: 'NewName',
      about: 'Running on Kratos',
    });

    expect(merged).toEqual({
      name: 'NewName',
      about: 'Running on Kratos',
      lud06: 'lnurl1legacy',
      pronouns: 'warrior',
      custom_runstr_club: 'sparta',
      nip05: 'athlete@nostr.example',
    });
  });
});
