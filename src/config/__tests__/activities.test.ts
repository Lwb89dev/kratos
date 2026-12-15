import {
  MOVEMENT_ACTIVITY_LIST,
  getActivityConfig,
  isMovementActivity,
  normalizeMovementActivityType,
} from '../activities';
import { isMovementWorkout, isRunningWorkout } from '../../utils/isRunningWorkout';

describe('Kratos Movement Activity Registry', () => {
  it('registers all 10 movement sports', () => {
    expect(MOVEMENT_ACTIVITY_LIST.length).toBe(10);
    const ids = MOVEMENT_ACTIVITY_LIST.map((a) => a.id);
    expect(ids).toEqual([
      'running',
      'marathon',
      'trail_running',
      'cycling',
      'gravel',
      'mtb',
      'hiking',
      'walking',
      'nordic_skiing',
      'ski_touring',
    ]);
  });

  it('normalizes multilingual & sport aliases accurately', () => {
    expect(normalizeMovementActivityType('fondo')).toBe('marathon');
    expect(normalizeMovementActivityType('trailrunning')).toBe('trail_running');
    expect(normalizeMovementActivityType('mountain_bike')).toBe('mtb');
    expect(normalizeMovementActivityType('sci di fondo')).toBe('nordic_skiing');
    expect(normalizeMovementActivityType('skialp')).toBe('ski_touring');
    expect(normalizeMovementActivityType('meditation')).toBeNull();
  });

  it('configures speed-primary bike sports with 5km splits and foot sports with 1km splits', () => {
    expect(getActivityConfig('cycling').primaryMetric).toBe('speed');
    expect(getActivityConfig('cycling').splitIntervalMeters).toBe(5000);
    expect(getActivityConfig('mtb').splitIntervalMeters).toBe(5000);
    expect(getActivityConfig('gravel').splitIntervalMeters).toBe(5000);
    expect(getActivityConfig('trail_running').primaryMetric).toBe('pace');
    expect(getActivityConfig('trail_running').emphasizeElevation).toBe(true);
    expect(getActivityConfig('trail_running').splitIntervalMeters).toBe(1000);
  });

  it('distinguishes strict isRunningWorkout from multi-sport isMovementWorkout', () => {
    expect(isRunningWorkout({ type: 'running' })).toBe(true);
    expect(isRunningWorkout({ type: 'cycling' })).toBe(false);
    expect(isMovementActivity('cycling')).toBe(true);
    expect(isMovementWorkout({ type: 'cycling' })).toBe(true);
    expect(isMovementWorkout({ type: 'trail_running' })).toBe(true);
    expect(isMovementWorkout({ type: 'ski_touring' })).toBe(true);
    expect(isMovementWorkout({ type: 'strength_training' })).toBe(false);
  });
});
