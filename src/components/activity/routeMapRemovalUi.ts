/**
 * Shared copy and feedback for asking relays to drop a published route map (summary + History).
 *
 * Wording rule: Nostr deletion is a request (NIP-09), never a guarantee. Labels and
 * toasts say "request"/"requested", not "removed", so the UI never promises the map is gone.
 */
import Toast from 'react-native-toast-message';
import type { RemoveRouteMapResult } from '../../services/nostr/removeRouteMap';

/** Button / menu label in the post-run summary and the History long-press menu. */
export const REMOVE_MAP_LABEL = 'Request route map removal';

export const REMOVE_MAP_CONFIRM = {
  title: 'Request route map removal?',
  message:
    'Kratos overwrites the map on relays with an empty version, sends a deletion request, ' +
    'and reposts this run with no location at all.\n\n' +
    'This is a request, not a guarantee. A relay that ignores it, and any app or indexer ' +
    'that already fetched the map, can keep a copy.',
  confirm: 'Send request',
};

export function showRemoveMapResult(result: RemoveRouteMapResult): void {
  switch (result.status) {
    case 'removed':
      Toast.show({
        type: 'success',
        text1: 'Removal requested',
        text2: 'Relays were asked to drop the map. The run is reposted without location.',
      });
      return;
    case 'removedNotReposted':
      Toast.show({
        type: 'info',
        text1: 'Removal requested',
        text2: 'The run couldn’t be reposted. Publish it again from History.',
      });
      return;
    case 'noSigner':
      Toast.show({
        type: 'error',
        text1: 'No external signer',
        text2: 'Sign in with Amber or Bunker to send the request.',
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
