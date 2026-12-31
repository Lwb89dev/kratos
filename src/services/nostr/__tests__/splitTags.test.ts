/**
 * The ride of 2026-12-31 was published as "21:37 min/km" at 12.7 km/h: its 5 km splits were
 * taken for 1 km ones.
 */
import { buildRun1301, type PublishableWorkout } from '../run1301';
import { splitMilestone } from '../../../utils/splitDistance';
import { parse1301Event } from '../../fitness/parse1301';

const split = (number: number, distanceKm: number, elapsedTime: number, splitTime: number) => ({
  number, distanceKm, elapsedTime, splitTime, pace: splitTime / 5, timestamp: 0,
});
const ride = {
  id: 'ride', userId: 'u', type: 'cycling', startTime: '2026-12-31T13:06:29.000Z', endTime: '2026-12-31T14:01:33.000Z',
  duration: 3304, distance: 11680, source: 'gps_tracker', syncedAt: '', unitSystem: 'metric',
  splits: [split(1, 5, 1255, 1255), split(2, 10, 2595, 1340)],
} as unknown as PublishableWorkout;
const tagsOf = (w: PublishableWorkout, name: string) => buildRun1301(w, '1').tags.filter((t) => t[0] === name);

test('a ride names its splits by distance and gives the real pace', () => {
  expect(tagsOf(ride, 'split')).toEqual([['split', '5', '00:20:55'], ['split', '10', '00:43:15']]);
  expect(tagsOf(ride, 'split_pace')).toEqual([['split_pace', '5', '251'], ['split_pace', '10', '268']]);
  expect(tagsOf(ride, 'avg_pace')).toEqual([['avg_pace', '04:42', 'min/km']]);
});

test('a run in miles', () => {
  const run = {
    ...ride, type: 'running', unitSystem: 'imperial', distance: 3218.68, duration: 960,
    splits: [split(1, 1.61, 480, 480), split(2, 3.22, 960, 480)],
  } as PublishableWorkout;
  expect(tagsOf(run, 'split').map((t) => t[1])).toEqual(['1', '2']);
  expect(tagsOf(run, 'split_pace').map((t) => t[2])).toEqual(['480', '480']);
  expect(tagsOf(run, 'avg_pace')).toEqual([['avg_pace', '08:00', 'min/mi']]);
});

test('milestones', () => {
  expect(splitMilestone({ number: 2, distanceKm: 10 }, true)).toBe(10);
  expect(splitMilestone({ number: 2, distanceKm: 16.09 }, false)).toBe(10); // 5 mile splits
  expect(splitMilestone({ number: 3, distanceKm: 0 }, true)).toBe(3);
});

test('reading a ride back without split_pace gives the pace per kilometre', () => {
  const { tags, content, createdAt } = buildRun1301(ride, '1');
  const back: any = parse1301Event({
    id: 'a'.repeat(64), pubkey: 'b'.repeat(64), kind: 1301, created_at: createdAt, content, sig: '',
    tags: tags.filter((t) => t[0] !== 'split_pace'),
  } as any);
  expect(back.splits.map((s: any) => [s.distanceKm, s.splitTime, Math.round(s.pace)])).toEqual([[5, 1255, 251], [10, 1340, 268]]);
});
