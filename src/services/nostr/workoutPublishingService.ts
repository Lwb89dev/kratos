/**
 * WorkoutPublishingService - signs and publishes a workout to Nostr:
 * - Always publishes NIP-101e `kind: 1301` workout note.
 * - When the user explicitly enables `includeRouteMap: true` and a GPS route exists,
 *   also publishes an addressable Kratos Route Map event (`kind: 33301`) with compact
 *   GeoJSON LineString + encoded polyline cross-linked to the `kind: 1301` note.
 * - When `includeRouteMap` is false, zero coordinates or map events are published.
 */

import { GlobalNDKService } from './GlobalNDKService';
import { NDKEvent } from '@nostr-dev-kit/ndk';
import type { NDKSigner } from '@nostr-dev-kit/ndk';
import Constants from 'expo-constants';
import { withTimeout, NOSTR_TIMEOUTS } from '../../utils/nostrTimeout';
import {
  buildRouteMapEvent33301,
  buildRun1301,
  type PublishableWorkout,
} from './run1301';

export type { PublishableWorkout } from './run1301';

export interface WorkoutPublishResult {
  success: boolean;
  eventId?: string;
  routeEventId?: string;
}

export class WorkoutPublishingService {
  private static instance: WorkoutPublishingService;

  private constructor() {}

  static getInstance(): WorkoutPublishingService {
    if (!WorkoutPublishingService.instance) {
      WorkoutPublishingService.instance = new WorkoutPublishingService();
    }
    return WorkoutPublishingService.instance;
  }

  async postWorkout(
    workout: PublishableWorkout,
    signer: NDKSigner,
    _userId: string
  ): Promise<WorkoutPublishResult> {
    const eventId = await this.publishWorkout1301(workout, signer);
    if (!eventId) {
      return { success: false };
    }

    let routeEventId: string | undefined;
    if (workout.includeRouteMap === true && workout.routePoints && workout.routePoints.length >= 2) {
      routeEventId = (await this.publishRouteMap33301(workout, eventId, signer)) || undefined;
    }

    return { success: true, eventId, routeEventId };
  }

  /** @returns the published kind 1301 event id, or null on failure (never throws). */
  async publishWorkout1301(
    workout: PublishableWorkout,
    signer: NDKSigner
  ): Promise<string | null> {
    try {
      const ndk = await GlobalNDKService.getInstance();
      const version = Constants.expoConfig?.version || '2.0.0';
      const { tags, content, createdAt } = buildRun1301(workout, version);

      const ndkEvent = new NDKEvent(ndk);
      ndkEvent.kind = 1301;
      ndkEvent.content = content;
      ndkEvent.tags = tags;
      ndkEvent.created_at = createdAt;

      const isAmberSigner =
        signer.constructor.name === 'AmberNDKSigner' ||
        (signer as any).AMBER_TIMEOUT_MS !== undefined;
      await withTimeout(
        ndkEvent.sign(signer),
        isAmberSigner ? NOSTR_TIMEOUTS.SIGN_AMBER : NOSTR_TIMEOUTS.SIGN,
        'Workout 1301 signing'
      );

      if (!(await GlobalNDKService.waitForMinimumConnection(1, 5000))) {
        console.warn('[WorkoutPublishing] No relays connected — attempting 1301 publish anyway');
      }

      const published = await withTimeout(
        ndkEvent.publish(),
        NOSTR_TIMEOUTS.PUBLISH,
        'Workout 1301 publishing'
      );
      const relayCount = published?.size ?? 0;
      if (relayCount === 0) {
        throw new Error('Published 1301 to 0 relays — no relay connections');
      }

      console.log(`📡 Published kind 1301 to ${relayCount} relay(s): ${ndkEvent.id}`);
      return ndkEvent.id || null;
    } catch (error) {
      console.error('[WorkoutPublishing] 1301 publish failed (non-blocking):', error);
      return null;
    }
  }

  /**
   * Publishes optional companion addressable Kratos Route Map event (`kind: 33301`).
   * Only called when user explicitly opted in (`includeRouteMap: true`).
   */
  async publishRouteMap33301(
    workout: PublishableWorkout,
    kind1301EventId: string,
    signer: NDKSigner
  ): Promise<string | null> {
    try {
      const version = Constants.expoConfig?.version || '2.0.0';
      const built = buildRouteMapEvent33301(workout, kind1301EventId, version);
      if (!built) return null;

      const ndk = await GlobalNDKService.getInstance();
      const ndkEvent = new NDKEvent(ndk);
      ndkEvent.kind = built.kind;
      ndkEvent.content = built.content;
      ndkEvent.tags = built.tags;
      ndkEvent.created_at = built.createdAt;

      const isAmberSigner =
        signer.constructor.name === 'AmberNDKSigner' ||
        (signer as any).AMBER_TIMEOUT_MS !== undefined;
      await withTimeout(
        ndkEvent.sign(signer),
        isAmberSigner ? NOSTR_TIMEOUTS.SIGN_AMBER : NOSTR_TIMEOUTS.SIGN,
        'Route map 33301 signing'
      );

      const published = await withTimeout(
        ndkEvent.publish(),
        NOSTR_TIMEOUTS.PUBLISH,
        'Route map 33301 publishing'
      );
      const relayCount = published?.size ?? 0;
      if (relayCount > 0) {
        console.log(`🗺️ Published kind 33301 route map to ${relayCount} relay(s): ${ndkEvent.id}`);
        return ndkEvent.id || null;
      }
      return null;
    } catch (error) {
      console.warn('[WorkoutPublishing] Route map 33301 publish failed (non-blocking):', error);
      return null;
    }
  }
}

export default WorkoutPublishingService.getInstance();
