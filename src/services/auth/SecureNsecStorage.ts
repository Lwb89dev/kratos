/**
 * SecureNsecStorage - Legacy Cleanup-Only Stub (Zero-nsec Hardened)
 *
 * Kratos NEVER stores or reads an `nsec` private key. This module exists strictly
 * to detect and permanently erase any residual legacy `nsec` key left on disk
 * from older pre-hardening builds.
 */

import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

const SECURE_KEY = 'user_nsec_secure';
const LEGACY_KEYS = [
  '@runstr:user_nsec',
  '@runstr:nsec_encrypted',
  '@runstr:encryption_key',
];

export const SecureNsecStorage = {
  async hasNsec(): Promise<boolean> {
    try {
      const legacySecure = await SecureStore.getItemAsync(SECURE_KEY);
      if (legacySecure) return true;
      const legacyPlain = await AsyncStorage.getItem('@runstr:user_nsec');
      return !!legacyPlain;
    } catch {
      return false;
    }
  },

  async clearNsec(): Promise<void> {
    await SecureStore.deleteItemAsync(SECURE_KEY).catch(() => {});
    await AsyncStorage.multiRemove(LEGACY_KEYS).catch(() => {});
  },
};

export default SecureNsecStorage;
