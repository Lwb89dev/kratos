/**
 * publishRun - Publish one run to Nostr as a kind 1301 note and record it
 * Shared by the post-run summary and History so both mark a run the same way:
 * WorkoutStatusTracker (never auto-publish twice) and, for runs stored on this
 * device, the LocalWorkout's syncedToNostr/nostrEventId fields.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import workoutPublishingService from './workoutPublishingService';
import type { PublishableWorkout } from './workoutPublishingService';
import { UnifiedSigningService } from '../auth/UnifiedSigningService';
import WorkoutStatusTracker from '../fitness/WorkoutStatusTracker';
import LocalWorkoutStorageService from '../fitness/LocalWorkoutStorageService';
import type { RelayDelivery } from './relayRebroadcast';

export type PublishRunResult =
  | { status: 'published'; eventId?: string; routeEventId?: string; delivery?: RelayDelivery }
  | { status: 'failed' }
  | { status: 'noSigner' };

/** Says where a published workout is, and where it can be seen. */
export function describeDelivery(delivery?: RelayDelivery): string {
  const reach =
    delivery && delivery.accepted < delivery.total
      ? `${delivery.accepted} of ${delivery.total} relays have it; Kratos keeps offering it to the others. `
      : '';
  return `${reach}Fitness apps show workout notes (kind 1301); social feeds usually don't.`;
}

/** Never throws: a failed publish leaves the run saved on this device. */
export async function publishRun(workout: PublishableWorkout): Promise<PublishRunResult> {
  try {
    const signer = await UnifiedSigningService.getInstance().getSigner();
    if (!signer) return { status: 'noSigner' };
    const npub = await AsyncStorage.getItem('@runstr:npub');
    const result = await workoutPublishingService.postWorkout(workout, signer, npub || 'unknown');
    if (!result.success) return { status: 'failed' };

    await WorkoutStatusTracker.markAsPosted(workout.id, result.eventId);
    if (result.eventId) {
      await LocalWorkoutStorageService.markAsSynced(
        workout.id,
        result.eventId,
        result.routeEventId,
        workout.includeRouteMap === true
      ).catch(() => {});
    }
    return {
      status: 'published',
      eventId: result.eventId,
      routeEventId: result.routeEventId,
      delivery: result.delivery,
    };
  } catch (error) {
    console.warn('[publishRun] Publish failed:', error);
    return { status: 'failed' };
  }
}
