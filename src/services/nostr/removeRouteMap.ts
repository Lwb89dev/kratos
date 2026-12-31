/**
 * removeRouteMapFromNostr - take a run's published route map back off Nostr.
 * See routeMapRemoval.ts for the three events this sends and why.
 *
 * Nothing here guarantees the map is gone. The tombstone is the stronger half:
 * relays replace an addressable event with a newer one by storage rule (NIP-01).
 * The NIP-09 deletion only asks; a relay that ignores kind 5 keeps serving the
 * old 1301 note, and any client or indexer that already fetched either keeps it.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { NDKEvent } from '@nostr-dev-kit/ndk';
import type { NDKSigner } from '@nostr-dev-kit/ndk';
import { GlobalNDKService } from './GlobalNDKService';
import { withTimeout, NOSTR_TIMEOUTS } from '../../utils/nostrTimeout';
import { UnifiedSigningService } from '../auth/UnifiedSigningService';
import LocalWorkoutStorageService from '../fitness/LocalWorkoutStorageService';
import WorkoutStatusTracker from '../fitness/WorkoutStatusTracker';
import workoutPublishingService from './workoutPublishingService';
import { relayRebroadcast } from './relayRebroadcast';
import { AutoBackupService } from '../backup/AutoBackupService';
import {
  buildRouteMapDeletion,
  buildRouteMapTombstone,
  toMapFreePublishable,
  type UnsignedEventDraft,
} from './routeMapRemoval';

export type RemoveRouteMapResult =
  /** Deletion sent and the run reposted without its map. */
  | { status: 'removed'; eventId: string }
  /** Deletion sent, but the map-free repost failed: the run is no longer on Nostr. */
  | { status: 'removedNotReposted' }
  | { status: 'failed' }
  | { status: 'noSigner' }
  | { status: 'notFound' };

async function signAndPublish(
  workoutId: string,
  draft: UnsignedEventDraft,
  signer: NDKSigner,
  label: string
): Promise<number> {
  const ndk = await GlobalNDKService.getInstance();
  const event = new NDKEvent(ndk);
  event.kind = draft.kind;
  event.tags = draft.tags;
  event.content = draft.content;
  event.created_at = draft.createdAt;
  await withTimeout(event.sign(signer), NOSTR_TIMEOUTS.SIGN_AMBER, `${label} signing`);
  const relays = await withTimeout(event.publish(), NOSTR_TIMEOUTS.PUBLISH, `${label} publishing`);
  // A relay that is down now may still hold the map: it gets the removal when it is back
  await relayRebroadcast.record(workoutId, event, relays, [...(ndk.pool?.relays?.keys() ?? [])], true);
  return relays?.size ?? 0;
}

/** Never throws. */
export async function removeRouteMapFromNostr(workoutId: string): Promise<RemoveRouteMapResult> {
  try {
    const local = await LocalWorkoutStorageService.getWorkoutById(workoutId);
    if (!local) return { status: 'notFound' };
    const signer = await UnifiedSigningService.getInstance().getSigner();
    if (!signer) return { status: 'noSigner' };
    const pubkey = (await signer.user()).pubkey;
    const now = Math.floor(Date.now() / 1000);

    // 0. Stop offering the map to relays that do not have it yet
    await relayRebroadcast.cancel(workoutId);

    // 1. Overwrite the addressable map. Stronger than the deletion (replacement is a storage
    //    rule, not a request), but best effort: the 1301 note can only be covered by step 2.
    await signAndPublish(workoutId, buildRouteMapTombstone(workoutId, now), signer, 'Route map tombstone').catch(
      (error) => console.warn('[removeRouteMap] Tombstone failed:', error)
    );

    // 2. NIP-09 deletion of the map and of the 1301 note that carried its location tags
    const deletion = buildRouteMapDeletion(
      pubkey,
      workoutId,
      { kind1301EventId: local.nostrEventId, routeEventId: local.routeNostrEventId },
      now
    );
    if ((await signAndPublish(workoutId, deletion, signer, 'Route map deletion')) === 0) {
      return { status: 'failed' };
    }
    await LocalWorkoutStorageService.updateWorkoutFields(workoutId, {
      routeNostrEventId: undefined,
      routeMapShared: false,
    });
    // Next backup drops this run's coordinates (they are no longer public)
    AutoBackupService.getInstance().scheduleBackup();

    // 3. Repost the run without any location data
    const npub = (await AsyncStorage.getItem('@runstr:npub')) || 'unknown';
    const unit = (await AsyncStorage.getItem('@runstr:unit_system')) === 'imperial' ? 'imperial' : 'metric';
    const eventId = await workoutPublishingService.publishWorkout1301(
      toMapFreePublishable(local, npub, unit),
      signer
    );
    if (!eventId) {
      await LocalWorkoutStorageService.updateWorkoutFields(workoutId, {
        syncedToNostr: false,
        nostrEventId: undefined,
      });
      await WorkoutStatusTracker.unmarkPosted(workoutId);
      return { status: 'removedNotReposted' };
    }
    await LocalWorkoutStorageService.markAsSynced(workoutId, eventId, undefined, false);
    await WorkoutStatusTracker.markAsPosted(workoutId, eventId);
    return { status: 'removed', eventId };
  } catch (error) {
    console.warn('[removeRouteMap] Failed:', error);
    return { status: 'failed' };
  }
}
