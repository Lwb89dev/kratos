/**
 * useHealthAppWorkouts - De-Googled stub (HealthKit and Health Connect removed in Kratos).
 * External watch workouts arrive via local-first SpellboundOS import (`SpellboundImportService`)
 * and are persisted directly in `LocalWorkoutStorageService`.
 */

import type { Workout } from '../../../types/workout';

const EMPTY_WORKOUTS: Workout[] = [];

export function useHealthAppWorkouts(_userId: string) {
  return {
    healthWorkouts: EMPTY_WORKOUTS,
    healthAvailable: false,
    healthPermission: false,
    isHealthSyncing: false,
    loadHealthWorkouts: async (_showLoading: boolean = false) => {},
    handleConnectHealth: async () => {},
  };
}
