/**
 * Shared copy and feedback for "Remove route map from Nostr" (summary + History).
 */
import Toast from 'react-native-toast-message';
import type { RemoveRouteMapResult } from '../../services/nostr/removeRouteMap';

export const REMOVE_MAP_CONFIRM = {
  title: 'Remove route map from Nostr?',
  message:
    'Kratos asks relays to delete the map and reposts this run with no location at all. ' +
    'Most relays honor deletion requests, but one that ignores them, or anyone who already ' +
    'saved the map, may still have a copy.',
  confirm: 'Remove map',
};

export function showRemoveMapResult(result: RemoveRouteMapResult): void {
  switch (result.status) {
    case 'removed':
      Toast.show({
        type: 'success',
        text1: 'Route map removed',
        text2: 'Deletion sent to relays. The run is on Nostr without location.',
      });
      return;
    case 'removedNotReposted':
      Toast.show({
        type: 'info',
        text1: 'Route map removed',
        text2: 'The run couldn’t be reposted. Publish it again from History.',
      });
      return;
    case 'noSigner':
      Toast.show({
        type: 'error',
        text1: 'No external signer',
        text2: 'Sign in with Amber or Bunker to send the deletion.',
      });
      return;
    default:
      Toast.show({
        type: 'error',
        text1: 'Couldn’t remove the map',
        text2: 'Couldn’t reach relays. Nothing changed; try again later.',
      });
  }
}
