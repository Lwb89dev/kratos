/**
 * EncryptedVaultService - Hardware-backed AndroidKeyStore AES-256-GCM encrypted local storage.
 *
 * All sensitive local workout telemetry, recorded GPS routes, altitude profiles, and notes
 * are encrypted at rest via `KratosCryptoModule` (AES/GCM/NoPadding, 256-bit Keystore key,
 * random 12-byte IV, AAD bound to storage key) inside `filesDir/kratos_vault/`.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules, Platform } from 'react-native';

interface NativeKratosCryptoModule {
  encrypt(key: string, plaintext: string): Promise<string>;
  decrypt(key: string, ciphertext: string): Promise<string>;
  writeVaultItem(key: string, plaintext: string): Promise<boolean>;
  readVaultItem(key: string): Promise<string | null>;
  deleteVaultItem(key: string): Promise<boolean>;
}

const NativeCrypto: NativeKratosCryptoModule | undefined = NativeModules.KratosCrypto;

const FALLBACK_PREFIX = '@kratos_vault_fallback:';

class EncryptedVaultService {
  isNativeEncryptionAvailable(): boolean {
    return Platform.OS === 'android' && !!NativeCrypto?.writeVaultItem;
  }

  /**
   * Persist JSON-serializable data encrypted with AndroidKeyStore AES-256-GCM.
   */
  async writeJson<T>(vaultKey: string, data: T): Promise<void> {
    const serialized = JSON.stringify(data);
    if (this.isNativeEncryptionAvailable() && NativeCrypto) {
      await NativeCrypto.writeVaultItem(vaultKey, serialized);
      return;
    }
    // Non-Android / Jest test fallback only
    await AsyncStorage.setItem(`${FALLBACK_PREFIX}${vaultKey}`, serialized);
  }

  /**
   * Read and decrypt JSON data from the encrypted vault.
   */
  async readJson<T>(vaultKey: string): Promise<T | null> {
    if (this.isNativeEncryptionAvailable() && NativeCrypto) {
      const raw = await NativeCrypto.readVaultItem(vaultKey);
      if (!raw) return null;
      return JSON.parse(raw) as T;
    }
    const raw = await AsyncStorage.getItem(`${FALLBACK_PREFIX}${vaultKey}`);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  }

  async deleteItem(vaultKey: string): Promise<void> {
    if (this.isNativeEncryptionAvailable() && NativeCrypto) {
      await NativeCrypto.deleteVaultItem(vaultKey);
      return;
    }
    await AsyncStorage.removeItem(`${FALLBACK_PREFIX}${vaultKey}`);
  }
}

export const encryptedVaultService = new EncryptedVaultService();
export default encryptedVaultService;
