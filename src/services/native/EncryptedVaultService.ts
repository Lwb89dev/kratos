/**
 * EncryptedVaultService - Hardware-backed AndroidKeyStore AES-256-GCM encrypted local storage.
 *
 * Security Hardening:
 * - On Android, FAILS CLOSED if `KratosCrypto` native module is unavailable
 *   (never silently downgrades to unencrypted storage).
 * - Non-Android fallback exists strictly for offline Jest unit tests.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules, Platform } from 'react-native';

interface NativeKratosCryptoModule {
  encrypt(key: string, plaintext: string): Promise<string>;
  decrypt(key: string, ciphertext: string): Promise<string>;
  writeVaultItem(key: string, plaintext: string): Promise<boolean>;
  readVaultItem(key: string): Promise<string | null>;
  deleteVaultItem(key: string): Promise<boolean>;
  purgeTransientCaches?(): Promise<boolean>;
}

const NativeCrypto: NativeKratosCryptoModule | undefined = NativeModules?.KratosCrypto;

const TEST_FALLBACK_PREFIX = '@kratos_vault_test:';

class EncryptedVaultService {
  isNativeEncryptionAvailable(): boolean {
    return Platform.OS === 'android' && !!NativeCrypto?.writeVaultItem;
  }

  private assertCryptoAvailable(): NativeKratosCryptoModule | null {
    if (Platform.OS === 'android') {
      if (!NativeCrypto?.writeVaultItem || !NativeCrypto?.readVaultItem) {
        throw new Error(
          'KratosCrypto AndroidKeyStore vault unavailable — refusing unencrypted storage access'
        );
      }
      return NativeCrypto;
    }
    return null;
  }

  async writeJson<T>(vaultKey: string, data: T): Promise<void> {
    const serialized = JSON.stringify(data);
    const native = this.assertCryptoAvailable();
    if (native) {
      await native.writeVaultItem(vaultKey, serialized);
      return;
    }
    // Jest / non-Android test environment only
    await AsyncStorage.setItem(`${TEST_FALLBACK_PREFIX}${vaultKey}`, serialized);
  }

  async readJson<T>(vaultKey: string): Promise<T | null> {
    const native = this.assertCryptoAvailable();
    if (native) {
      const raw = await native.readVaultItem(vaultKey);
      if (!raw) return null;
      return JSON.parse(raw) as T;
    }
    const raw = await AsyncStorage.getItem(`${TEST_FALLBACK_PREFIX}${vaultKey}`);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  }

  async deleteItem(vaultKey: string): Promise<void> {
    const native = this.assertCryptoAvailable();
    if (native) {
      await native.deleteVaultItem(vaultKey);
      return;
    }
    await AsyncStorage.removeItem(`${TEST_FALLBACK_PREFIX}${vaultKey}`);
  }

  /**
   * Wipe unencrypted Fresco/OkHttp map-tile and transient HTTP disk caches on Android.
   */
  async purgeTransientCaches(): Promise<void> {
    if (Platform.OS === 'android' && NativeCrypto?.purgeTransientCaches) {
      await NativeCrypto.purgeTransientCaches().catch(() => {});
    }
  }
}

export const encryptedVaultService = new EncryptedVaultService();
export default encryptedVaultService;
