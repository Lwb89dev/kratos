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
import { securityRateLimiter } from '../../utils/security';
import { relayRebroadcast, type RelayDelivery } from './relayRebroadcast';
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
  /** How many relays took the workout note; the others are tried again later */
  delivery?: RelayDelivery;
}

/** Longest wait for one relay (NDK's own 2.5 s is short for a phone reconnecting outdoors). */
const RELAY_TIMEOUT_MS = 6000;

const poolUrls = (ndk: any): string[] => [...(ndk?.pool?.relays?.keys?.() ?? [])];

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
    if (!securityRateLimiter.allow('nostr_workout_publish', 5, 60_000)) {
      console.warn('[WorkoutPublishing] Rate limit reached — wait before publishing again');
      return { success: false };
    }
    let delivery: RelayDelivery | undefined;
    const eventId = await this.publishWorkout1301(workout, signer, (d) => {
      delivery = d;
    });
    if (!eventId) {
      return { success: false };
    }

    let routeEventId: string | undefined;
    if (workout.includeRouteMap === true && workout.routePoints && workout.routePoints.length >= 2) {
      routeEventId = (await this.publishRouteMap33301(workout, eventId, signer)) || undefined;
    }

    return { success: true, eventId, routeEventId, delivery };
  }

  /** @returns the published kind 1301 event id, or null on failure (never throws). */
  async publishWorkout1301(
    workout: PublishableWorkout,
    signer: NDKSigner,
    onDelivery?: (delivery: RelayDelivery) => void
  ): Promise<string | null> {
    try {
      const ndk = await GlobalNDKService.getInstance();
      const version = Constants.expoConfig?.version || '0.3.0';
      const { tags, content, createdAt } = buildRun1301(workout, version);

      const ndkEvent = new NDKEvent(ndk);
      ndkEvent.kind = 1301;
      ndkEvent.content = content;
      ndkEvent.tags = tags;
      ndkEvent.created_at = createdAt;

      // All Kratos signers are external (Amber NIP-55 / Bunker NIP-46)
      await withTimeout(
        ndkEvent.sign(signer),
        NOSTR_TIMEOUTS.SIGN_AMBER,
        'Workout 1301 signing'
      );

      if (!(await GlobalNDKService.waitForMinimumConnection(1, 5000))) {
        console.warn('[WorkoutPublishing] No relays connected — attempting 1301 publish anyway');
      }

      const published = await withTimeout(
        ndkEvent.publish(undefined, RELAY_TIMEOUT_MS),
        NOSTR_TIMEOUTS.PUBLISH,
        'Workout 1301 publishing'
      );
      const relayCount = published?.size ?? 0;
      if (relayCount === 0) {
        throw new Error('Published 1301 to 0 relays — no relay connections');
      }

      const delivery = await relayRebroadcast.record(workout.id, ndkEvent, published, poolUrls(ndk));
      onDelivery?.(delivery);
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
      const version = Constants.expoConfig?.version || '0.3.0';
      const built = buildRouteMapEvent33301(workout, kind1301EventId, version);
      if (!built) return null;

      const ndk = await GlobalNDKService.getInstance();
      const ndkEvent = new NDKEvent(ndk);
      ndkEvent.kind = built.kind;
      ndkEvent.content = built.content;
      ndkEvent.tags = built.tags;
      ndkEvent.created_at = built.createdAt;

      await withTimeout(
        ndkEvent.sign(signer),
        NOSTR_TIMEOUTS.SIGN_AMBER,
        'Route map 33301 signing'
      );

      const published = await withTimeout(
        ndkEvent.publish(undefined, RELAY_TIMEOUT_MS),
        NOSTR_TIMEOUTS.PUBLISH,
        'Route map 33301 publishing'
      );
      const relayCount = published?.size ?? 0;
      if (relayCount > 0) {
        await relayRebroadcast.record(workout.id, ndkEvent, published, poolUrls(ndk));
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
