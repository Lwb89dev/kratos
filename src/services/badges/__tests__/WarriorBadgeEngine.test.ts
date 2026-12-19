import { MOVEMENT_ACTIVITY_LIST } from '../../../config/activities';
import { WARRIOR_BADGES, getBadgesForSport } from '../../../config/warriorBadges';
import {
  evaluateWorkoutEligibility,
  mergePersistedBadgeUnlocks,
  reconcileWarriorBadges,
  type BadgeWorkoutInput,
  type PersistedBadgeUnlock,
} from '../WarriorBadgeEngine';

describe('WarriorBadges Catalog & Engine', () => {
  test('catalog has 41 unique badges with strictly increasing thresholds per sport', () => {
    expect(WARRIOR_BADGES).toHaveLength(41);
    const ids = new Set(WARRIOR_BADGES.map((b) => b.id));
    expect(ids.size).toBe(41);

    for (const sport of MOVEMENT_ACTIVITY_LIST) {
      const tiers = getBadgesForSport(sport.id);
      expect(tiers).toHaveLength(4);
      expect(tiers.map((t) => t.tier)).toEqual([1, 2, 3, 4]);
      for (let i = 1; i < tiers.length; i++) {
        expect(tiers[i].thresholdMeters).toBeGreaterThan(tiers[i - 1].thresholdMeters);
      }
    }
  });

  test('counts GPS, SpellboundOS, and historical RUNSTR imported 1301 workouts while excluding manual', () => {
    const base = Date.parse('2026-10-01T08:00:00Z');
    const workouts: BadgeWorkoutInput[] = [
      // Local GPS run: 10 km in 50 min
      {
        id: 'gps-1',
        type: 'running',
        startTime: new Date(base).toISOString(),
        duration: 3000,
        distance: 10_000,
        source: 'gps_tracker',
      },
      // SpellboundOS watch run: 10 km in 52 min (next day)
      {
        id: 'watch-1',
        type: 'running',
        startTime: new Date(base + 86_400_000).toISOString(),
        duration: 3120,
        distance: 10_000,
        source: 'spellboundos',
      },
      // Historical RUNSTR kind 1301 import: 6 km in 30 min (day 3) -> crosses 25 km Tier I!
      {
        id: 'runstr-1',
        type: 'run',
        startTime: new Date(base + 2 * 86_400_000).toISOString(),
        duration: 1800,
        distance: 6_000,
        source: 'imported_nostr',
        nostrDataSource: 'RUNSTR',
        nostrEventId: 'a'.repeat(64),
      },
      // Manual entry MUST be excluded
      {
        id: 'manual-1',
        type: 'running',
        startTime: new Date(base + 3 * 86_400_000).toISOString(),
        duration: 3600,
        distance: 200_000,
        source: 'manual_entry',
      },
      // Imported manual 1301 MUST be excluded
      {
        id: 'nostr-manual-1',
        type: 'running',
        startTime: new Date(base + 4 * 86_400_000).toISOString(),
        duration: 3600,
        distance: 50_000,
        source: 'imported_nostr',
        nostrDataSource: 'manual',
      },
    ];

    const res = reconcileWarriorBadges(workouts, [], 1_700_000_000_000);
    expect(res.sportProgress.running.validatedMeters).toBe(26_000);
    expect(res.sportProgress.running.unlockedCount).toBe(1);
    expect(res.newlyUnlocked.map((b) => b.id)).toEqual(['kratos.warrior.running.t1.v1']);
    expect(res.rejectedCount).toBe(2);
  });

  test('rejects physically implausible speed (motorized GPS glitch) and micro jitter workouts', () => {
    // 50 km running in 10 minutes (~300 km/h) -> rejected
    expect(
      evaluateWorkoutEligibility({
        id: 'car-glitch',
        type: 'running',
        startTime: '2026-10-01T08:00:00Z',
        duration: 600,
        distance: 50_000,
        source: 'gps_tracker',
      })
    ).toBeNull();

    // 100 m jitter -> rejected
    expect(
      evaluateWorkoutEligibility({
        id: 'tiny',
        type: 'walking',
        startTime: '2026-10-01T08:00:00Z',
        duration: 120,
        distance: 100,
        source: 'gps_tracker',
      })
    ).toBeNull();
  });

  test('deduplicates overlapping watch + phone recordings and duplicate nostrEventId', () => {
    const start = '2026-10-05T07:00:00Z';
    const workouts: BadgeWorkoutInput[] = [
      {
        id: 'phone-gps',
        type: 'running',
        startTime: start,
        duration: 3600,
        distance: 12_000,
        source: 'gps_tracker',
        nostrEventId: 'b'.repeat(64),
      },
      // Overlapping watch copy of same session
      {
        id: 'watch-copy',
        type: 'running',
        startTime: '2026-10-05T07:01:00Z',
        duration: 3550,
        distance: 11_900,
        source: 'spellboundos',
      },
      // Duplicate Nostr event import
      {
        id: 'nostr-dup',
        type: 'running',
        startTime: '2026-10-05T09:00:00Z',
        duration: 3600,
        distance: 12_000,
        source: 'imported_nostr',
        nostrEventId: 'b'.repeat(64),
      },
    ];

    const res = reconcileWarriorBadges(workouts, [], 1_700_000_000_000);
    expect(res.sportProgress.running.validatedMeters).toBe(12_000);
    expect(res.deduplicatedCount).toBe(2);
  });

  test('preserves previously unlocked achievements monotonically even if workouts are later pruned', () => {
    const existing: PersistedBadgeUnlock[] = [
      {
        badgeId: 'kratos.warrior.walking.t4.v1',
        unlockedAt: 1_690_000_000_000,
        nip58AwardEventId: 'c'.repeat(64),
        shownOnNostrProfile: true,
      },
    ];

    const res = reconcileWarriorBadges([], existing, 1_700_000_000_000);
    expect(res.unlocks).toHaveLength(1);
    expect(res.unlocks[0]).toEqual(existing[0]);
    expect(res.newlyUnlocked).toHaveLength(0);

    const merged = mergePersistedBadgeUnlocks(existing, [
      {
        badgeId: 'kratos.warrior.walking.t4.v1',
        unlockedAt: 1_710_000_000_000,
        sharedAsNoteEventId: 'd'.repeat(64),
      },
    ]);
    expect(merged[0].unlockedAt).toBe(1_690_000_000_000);
    expect(merged[0].shownOnNostrProfile).toBe(true);
    expect(merged[0].sharedAsNoteEventId).toBe('d'.repeat(64));
  });

  test('unlocks Pantheon Supreme when 3+ sports reach Tier III Champion', () => {
    const base = Date.parse('2026-01-01T08:00:00Z');
    const workouts: BadgeWorkoutInput[] = [];
    // Helper: add N non-overlapping days of workouts for a sport
    const addSessions = (sport: string, count: number, distM: number, durS: number, dayOffset: number) => {
      for (let i = 0; i < count; i++) {
        workouts.push({
          id: `${sport}-${i}`,
          type: sport,
          startTime: new Date(base + (dayOffset + i) * 86_400_000).toISOString(),
          duration: durS,
          distance: distM,
          source: 'gps_tracker',
        });
      }
    };

    // Trail Running T3 = 500 km (25 x 20 km)
    addSessions('trail_running', 25, 20_000, 7200, 0);
    // Hiking T3 = 450 km (18 x 25 km)
    addSessions('hiking', 18, 25_000, 18000, 30);
    // Ski Touring T3 = 350 km (14 x 25 km)
    addSessions('ski_touring', 14, 25_000, 9000, 60);

    const res = reconcileWarriorBadges(workouts, [], 1_700_000_000_000);
    expect(res.pantheonProgress.tierThreeSportsCount).toBe(3);
    expect(res.pantheonProgress.unlocked).toBe(true);
    expect(res.newlyUnlocked.some((b) => b.id === 'kratos.warrior.pantheon.t5.v1')).toBe(true);
  });
});
