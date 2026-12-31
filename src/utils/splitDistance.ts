/**
 * Where a split lies, in the user's unit. Cycling is split every 5 km (or miles), so split
 * number 2 of a ride is kilometre 10, not kilometre 2.
 */

import type { Split } from '../services/activity/SplitTrackingService';

const KM_PER_MILE_SPLIT = 1.609; // SplitTrackingService counts 1609 m to the mile

export function splitMilestone(split: Pick<Split, 'number' | 'distanceKm'>, isMetric: boolean): number {
  const units = Math.round((split.distanceKm || 0) / (isMetric ? 1 : KM_PER_MILE_SPLIT));
  return units >= 1 ? units : split.number;
}
