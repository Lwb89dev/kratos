/**
 * Nostr Public-Key Utilities (Zero-nsec Hardened)
 *
 * Security Hardening:
 * - All local `nsec` generation, storage, decoding, and legacy XOR routines
 *   have been permanently removed. Kratos only handles PUBLIC Nostr identifiers
 *   (`npub` / `hexPubkey`) and external signers (Amber NIP-55 / Bunker NIP-46).
 */

import { nip19 } from '@nostr-dev-kit/ndk';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SecureNsecStorage } from '../services/auth/SecureNsecStorage';
import { isValidHex64 } from './security';

const STORAGE_KEYS = {
  NSEC: '@runstr:user_nsec',
  NSEC_ENCRYPTED: '@runstr:nsec_encrypted',
  NPUB: '@runstr:npub',
  HEX_PUBKEY: '@runstr:hex_pubkey',
  AUTH_METHOD: '@runstr:auth_method',
  ENCRYPTION_KEY: '@runstr:encryption_key',
} as const;

export async function getNpubFromStorage(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(STORAGE_KEYS.NPUB);
  } catch {
    return null;
  }
}

export async function getHexPubkeyFromStorage(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(STORAGE_KEYS.HEX_PUBKEY);
  } catch {
    return null;
  }
}

export async function getAuthMethod(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(STORAGE_KEYS.AUTH_METHOD);
  } catch {
    return null;
  }
}

/**
 * Clear all Nostr identity metadata & scrub any legacy private-key artifacts.
 */
export async function clearNostrStorage(): Promise<void> {
  try {
    await SecureNsecStorage.clearNsec();
    await AsyncStorage.multiRemove([
      STORAGE_KEYS.NSEC,
      STORAGE_KEYS.NSEC_ENCRYPTED,
      STORAGE_KEYS.NPUB,
      STORAGE_KEYS.HEX_PUBKEY,
      STORAGE_KEYS.AUTH_METHOD,
      STORAGE_KEYS.ENCRYPTION_KEY,
      '@runstr:amber_pubkey',
    ]);
  } catch (error) {
    console.error('Error clearing Nostr storage:', error);
  }
}

export async function hasStoredNostrKeys(): Promise<boolean> {
  try {
    const method = await AsyncStorage.getItem(STORAGE_KEYS.AUTH_METHOD);
    if (method !== 'amber' && method !== 'bunker') return false;
    const npub = await getNpubFromStorage();
    return !!npub;
  } catch {
    return false;
  }
}

export function generateDisplayName(npub: string): string {
  try {
    const shortNpub = npub.slice(5, 13);
    return `athlete_${shortNpub}`;
  } catch {
    return 'Anonymous Athlete';
  }
}

export function normalizeUserKeyForStorage(userPubkey: string): string | null {
  try {
    if (userPubkey.startsWith('npub1')) return userPubkey;
    if (isValidHex64(userPubkey)) return nip19.npubEncode(userPubkey.toLowerCase());
    return null;
  } catch {
    return null;
  }
}

export async function getUserNostrIdentifiers(): Promise<{
  npub: string | null;
  hexPubkey: string | null;
} | null> {
  try {
    const values = await AsyncStorage.multiGet([
      STORAGE_KEYS.NPUB,
      STORAGE_KEYS.HEX_PUBKEY,
    ]);
    const npub = values[0][1];
    const hexPubkey = values[1][1];

    if (!npub && !hexPubkey) return null;

    if (npub && !hexPubkey) {
      try {
        const decoded = nip19.decode(npub);
        if (decoded.type === 'npub' && typeof decoded.data === 'string' && isValidHex64(decoded.data)) {
          await AsyncStorage.setItem(STORAGE_KEYS.HEX_PUBKEY, decoded.data);
          return { npub, hexPubkey: decoded.data };
        }
      } catch {
        return { npub, hexPubkey: null };
      }
    }

    return { npub, hexPubkey };
  } catch {
    return null;
  }
}
