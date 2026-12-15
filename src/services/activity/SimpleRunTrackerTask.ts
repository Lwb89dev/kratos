/**
 * SimpleRunTrackerTask - Pure AOSP GPS point validation & filtering
 *
 * Replaces the legacy expo-task-manager / expo-location background task.
 * Native GPS collection now runs inside `KratosLocationForegroundService`
 * (`android.location.LocationManager`), emitting raw GNSS fixes to JS and
 * buffering fixes while backgrounded.
 */

import { getActivityConfig, type MovementActivityType } from '../../config/activities';
import { calculateDistance } from '../../utils/gpsValidation';
import type { AospLocationObject } from '../native/AospLocationService';
import type { GPSPoint } from './SimpleRunTracker';

export interface FilterLocationsResult {
  validPoints: GPSPoint[];
  lastValidPoint: GPSPoint | null;
}

/**
 * Filter a batch of raw AOSP GNSS locations using sport-specific thresholds
 * from the central `MOVEMENT_ACTIVITIES` registry.
 */
export function filterIncomingAospLocations(
  locations: AospLocationObject[],
  activityType: MovementActivityType,
  previousValidPoint: GPSPoint | null
): FilterLocationsResult {
  const { gps: thresholds } = getActivityConfig(activityType);
  let lastValid = previousValidPoint;
  const validPoints: GPSPoint[] = [];

  for (const loc of locations) {
    const { latitude, longitude, accuracy, altitude, speed } = loc.coords;

    // 1. Validate coordinate bounds
    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      continue;
    }

    // 2. Accuracy gate
    const effectiveAccuracy = accuracy ?? 999;
    if (effectiveAccuracy > thresholds.maxAccuracy) {
      continue;
    }

    const currentPoint: GPSPoint = {
      latitude,
      longitude,
      altitude: altitude !== null && altitude !== undefined && Number.isFinite(altitude)
        ? altitude
        : undefined,
      timestamp: loc.timestamp || Date.now(),
      accuracy: accuracy ?? undefined,
      speed: speed !== null && speed !== undefined && Number.isFinite(speed) && speed >= 0
        ? speed
        : undefined,
    };

    if (!lastValid) {
      validPoints.push(currentPoint);
      lastValid = currentPoint;
      continue;
    }

    // 3. Minimum time interval
    const timeDiffSec = (currentPoint.timestamp - lastValid.timestamp) / 1000;
    if (timeDiffSec < 0.8) {
      continue;
    }

    // 4. Distance + jitter + teleport gates
    const distance = calculateDistance(
      {
        latitude: lastValid.latitude,
        longitude: lastValid.longitude,
        timestamp: lastValid.timestamp,
        accuracy: lastValid.accuracy,
      },
      {
        latitude: currentPoint.latitude,
        longitude: currentPoint.longitude,
        timestamp: currentPoint.timestamp,
        accuracy: currentPoint.accuracy,
      }
    );

    if (distance < thresholds.minDistance) {
      continue;
    }

    if (distance > thresholds.maxTeleport) {
      continue;
    }

    // 5. Speed gate (m/s)
    const computedSpeed = currentPoint.speed ?? distance / timeDiffSec;
    if (computedSpeed > thresholds.maxSpeed) {
      continue;
    }

    validPoints.push(currentPoint);
    lastValid = currentPoint;
  }

  return {
    validPoints,
    lastValidPoint: lastValid,
  };
}
