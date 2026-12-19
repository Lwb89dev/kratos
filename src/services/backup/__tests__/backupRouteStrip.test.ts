/**
 * Coordinates enter the encrypted relay backup only for runs whose map is public.
 */
import { chunkWorkouts, prepareWorkoutsForBackup } from '../backupChunks';
import type { LocalWorkout } from '../../fitness/LocalWorkoutStorageService';

const route = Array.from({ length: 300 }, (_, i) => ({
  lat: 45.4642 + i * 0.0001,
  lon: 9.19 + i * 0.0001,
  ts: 1_700_000_000_000 + i * 1000,
}));

const run = (id: string, extra: Partial<LocalWorkout>): LocalWorkout =>
  ({
    id,
    type: 'running',
    startTime: `2026-12-${id.padStart(2, '0')}T08:00:00.000Z`,
    endTime: `2026-12-${id.padStart(2, '0')}T08:30:00.000Z`,
    duration: 1800,
    distance: 5000,
    source: 'gps_tracker',
    createdAt: '2026-12-01T00:00:00.000Z',
    syncedToNostr: false,
    routePoints: route,
    ...extra,
  }) as LocalWorkout;

describe('prepareWorkoutsForBackup', () => {
  const input = [
    run('1', {}), // never published
    run('2', { syncedToNostr: true, nostrEventId: 'a', routeMapShared: false }), // published, map OFF
    run('3', { syncedToNostr: true, nostrEventId: 'b' }), // older build, choice unknown
    run('4', { syncedToNostr: true, nostrEventId: 'c', routeMapShared: true }), // map ON
    run('5', { syncedToNostr: true, nostrEventId: 'd', routeNostrEventId: 'm' }), // map event known
  ];
  const out = prepareWorkoutsForBackup(input);

  test('runs whose map is not public carry no routePoints at all', () => {
    for (const w of out.slice(0, 3)) expect('routePoints' in w).toBe(false);
  });

  test('runs with a public map keep a compacted route', () => {
    expect(out[3].routePoints!.length).toBeGreaterThan(1);
    expect(out[3].routePoints!.length).toBeLessThanOrEqual(180);
    expect(out[4].routePoints!.length).toBeGreaterThan(1);
  });

  test('the serialized chunk of private runs contains no coordinates', () => {
    const chunks = chunkWorkouts(out.slice(0, 3));
    expect(JSON.stringify(chunks)).not.toMatch(/45\.46|9\.19|"lat"|"lon"/);
  });

  test('the local workouts are not mutated', () => {
    expect(input[0].routePoints).toHaveLength(300);
  });
});
