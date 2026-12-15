/**
 * BunkerAuthProvider - NIP-46 Remote Signer (`bunker://`) Authentication
 *
 * Security model (matching Roadstr's zero-nsec design):
 * - The user's real Nostr private key NEVER enters Kratos.
 * - Kratos generates an ephemeral NIP-46 client pairing key stored strictly
 *   inside the hardware-backed AndroidKeyStore AES-256-GCM vault (`kratos_bunker_session_v1`).
 * - Every `bunker://` URI is strictly validated (`wss://` relays only, anti-SSRF private IP blocklist).
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import NDK, { NDKNip46Signer, NDKPrivateKeySigner, nip19 } from '@nostr-dev-kit/ndk';
import type { AuthResult, User } from '../../../types';
import { GlobalNDKService } from '../../nostr/GlobalNDKService';
import { DirectNostrProfileService } from '../../user/directNostrProfileService';
import { encryptedVaultService } from '../../native/EncryptedVaultService';
import { isSafeRelayWssUrl, isValidHex64, validateBunkerUri } from '../../../utils/security';

export const BUNKER_VAULT_KEY = 'kratos_bunker_session_v1';
const BUNKER_CONNECT_TIMEOUT_MS = 30_000;

export interface StoredBunkerSession {
  payload: string;
  userPubkey: string;
  relays: string[];
  connectedAt: string;
}

export class BunkerAuthProvider {
  private static activeSigner: NDKNip46Signer | null = null;
  private static activeBunkerNdk: NDK | null = null;

  /**
   * Connect to a remote NIP-46 bunker using a `bunker://<pubkey>?relay=wss://...` URI.
   */
  async signIn(bunkerUriInput: string): Promise<AuthResult> {
    const validation = validateBunkerUri(bunkerUriInput);
    if (!validation.valid) {
      return { success: false, error: validation.error };
    }

    const { normalizedUri, relays } = validation.data;
    let bunkerNdk: NDK | null = null;
    let signer: NDKNip46Signer | null = null;

    try {
      // Dedicated NDK pool strictly limited to validated wss:// bunker relays (outbox disabled)
      bunkerNdk = new NDK({
        explicitRelayUrls: relays,
        autoConnectUserRelays: false,
        enableOutboxModel: false,
      });
      await bunkerNdk.connect(10_000);

      const localPairingKey = NDKPrivateKeySigner.generate();
      signer = NDKNip46Signer.bunker(bunkerNdk, normalizedUri, localPairingKey);

      const user = await Promise.race([
        signer.blockUntilReady(),
        new Promise<never>((_, reject) =>
          setTimeout(
            () =>
              reject(
                new Error(
                  'Remote bunker did not respond within 30s. Approve the connection in your signer app and verify relay reachability.'
                )
              ),
            BUNKER_CONNECT_TIMEOUT_MS
          )
        ),
      ]);

      const hexPubkey = user?.pubkey?.toLowerCase();
      if (!isValidHex64(hexPubkey)) {
        throw new Error('Remote bunker returned an invalid public key.');
      }

      const npub = nip19.npubEncode(hexPubkey);
      const session: StoredBunkerSession = {
        payload: signer.toPayload(),
        userPubkey: hexPubkey,
        relays,
        connectedAt: new Date().toISOString(),
      };

      // Persist ephemeral NIP-46 client pairing payload strictly in AES-256-GCM vault
      await encryptedVaultService.writeJson(BUNKER_VAULT_KEY, session);

      // Persist public identity metadata (encrypted via EncryptedAsyncStorageBridge)
      await AsyncStorage.setItem('@runstr:auth_method', 'bunker');
      await AsyncStorage.setItem('@runstr:npub', npub);
      await AsyncStorage.setItem('@runstr:hex_pubkey', hexPubkey);
      await AsyncStorage.removeItem('@runstr:amber_pubkey');

      BunkerAuthProvider.disposeActive();
      BunkerAuthProvider.activeBunkerNdk = bunkerNdk;
      BunkerAuthProvider.activeSigner = signer;

      const globalNdk = await GlobalNDKService.getInstance();
      globalNdk.signer = signer;

      let directUser = null;
      try {
        directUser = await DirectNostrProfileService.getCurrentUserProfile();
      } catch {
        directUser = await DirectNostrProfileService.getFallbackProfile();
      }

      const appUser: User = directUser
        ? {
            id: directUser.id,
            name: directUser.name,
            email: directUser.email,
            npub: directUser.npub,
            role: directUser.role || 'member',
            teamId: directUser.teamId,
            currentTeamId: directUser.currentTeamId,
            createdAt: directUser.createdAt,
            lastSyncAt: directUser.lastSyncAt,
            bio: directUser.bio,
            website: directUser.website,
            picture: directUser.picture,
            banner: directUser.banner,
            lud16: directUser.lud16,
            displayName: directUser.displayName,
          }
        : {
            id: npub,
            name: 'Bunker Athlete',
            email: '',
            npub,
            role: 'member',
            createdAt: new Date().toISOString(),
          };

      return {
        success: true,
        user: appUser,
        needsOnboarding: false,
        needsRoleSelection: false,
      };
    } catch (error) {
      try {
        signer?.stop();
      } catch {}
      try {
        if (bunkerNdk) {
          for (const relay of bunkerNdk.pool.relays.values()) {
            relay.disconnect();
          }
        }
      } catch {}
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Bunker connection failed',
      };
    }
  }

  /**
   * Restore a previously paired NIP-46 bunker signer from the encrypted vault.
   */
  static async restoreSigner(): Promise<NDKNip46Signer | null> {
    if (BunkerAuthProvider.activeSigner) {
      return BunkerAuthProvider.activeSigner;
    }

    const session = await encryptedVaultService.readJson<StoredBunkerSession>(BUNKER_VAULT_KEY);
    if (
      !session?.payload ||
      !isValidHex64(session.userPubkey) ||
      !Array.isArray(session.relays) ||
      session.relays.length === 0
    ) {
      return null;
    }

    const validatedRelays = session.relays.filter((r) => isSafeRelayWssUrl(r));
    if (validatedRelays.length === 0) {
      return null;
    }

    const bunkerNdk = new NDK({
      explicitRelayUrls: validatedRelays,
      autoConnectUserRelays: false,
      enableOutboxModel: false,
    });
    await bunkerNdk.connect(10_000);

    const signer = await NDKNip46Signer.fromPayload(session.payload, bunkerNdk);
    await Promise.race([
      signer.blockUntilReady(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Bunker signer reconnect timed out')), BUNKER_CONNECT_TIMEOUT_MS)
      ),
    ]);

    BunkerAuthProvider.activeBunkerNdk = bunkerNdk;
    BunkerAuthProvider.activeSigner = signer;
    return signer;
  }

  static async hasStoredSession(): Promise<boolean> {
    try {
      const session = await encryptedVaultService.readJson<StoredBunkerSession>(BUNKER_VAULT_KEY);
      return !!(session?.payload && isValidHex64(session.userPubkey));
    } catch {
      return false;
    }
  }

  static disposeActive(): void {
    try {
      BunkerAuthProvider.activeSigner?.stop();
    } catch {}
    BunkerAuthProvider.activeSigner = null;

    if (BunkerAuthProvider.activeBunkerNdk) {
      for (const relay of BunkerAuthProvider.activeBunkerNdk.pool.relays.values()) {
        try {
          relay.disconnect();
        } catch {}
      }
      BunkerAuthProvider.activeBunkerNdk = null;
    }
  }

  static async clearSession(): Promise<void> {
    BunkerAuthProvider.disposeActive();
    await encryptedVaultService.deleteItem(BUNKER_VAULT_KEY).catch(() => {});
  }
}

export default BunkerAuthProvider;
