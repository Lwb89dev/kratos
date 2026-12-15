/**
 * Public-Key Auth Storage Helpers (Zero-nsec Hardened)
 *
 * All local `nsec` storage, retrieval, and legacy XOR routines have been removed.
 * Only public `npub` lookup and cleanup helpers remain.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { SecureNsecStorage } from '../services/auth/SecureNsecStorage';

const STORAGE_KEYS = {
  NPUB: '@runstr:npub',
  HEX_PUBKEY: '@runstr:hex_pubkey',
  AUTH_VERSION: '@runstr:auth_version',
  AUTH_METHOD: '@runstr:auth_method',
  NSEC_PLAIN: '@runstr:user_nsec',
  NSEC_ENCRYPTED: '@runstr:nsec_encrypted',
  ENCRYPTION_KEY: '@runstr:encryption_key',
};

export async function clearAuthenticationStorage(): Promise<void> {
  await SecureNsecStorage.clearNsec();
  await AsyncStorage.multiRemove(Object.values(STORAGE_KEYS));
}

export async function getNpub(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(STORAGE_KEYS.NPUB);
  } catch {
    return null;
  }
}
