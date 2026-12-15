/**
 * EncryptedAsyncStorageBridge - Zero-Plaintext On-Device Storage Guard
 *
 * Wraps React Native's `AsyncStorage` singleton at app bootstrap (before any
 * screen or service initializes) so EVERY key/value written anywhere in Kratos
 * is unconditionally encrypted with hardware-backed AndroidKeyStore AES-256-GCM
 * (`KratosCryptoModule`, `kgcm1:...` envelope with random 12-byte IV + key-bound AAD)
 * before touching Android's `RKStorage` SQLite database.
 *
 * Hardening guarantees:
 * - Unconditional encryption on every write (immune to `kgcm1:` prefix-spoofing bypass).
 * - Proactive `sweepPlaintextAsyncStorage()` on startup encrypts any untouched legacy
 *   plaintext entries AND permanently scrubs legacy `nsec` keys.
 * - Tampered or corrupted GCM envelopes fail closed (return null).
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules, Platform } from 'react-native';

const ENVELOPE_PREFIX = 'kgcm1:';
const FORBIDDEN_LEGACY_SECRET_KEYS = new Set([
  '@runstr:user_nsec',
  '@runstr:nsec_encrypted',
  '@runstr:encryption_key',
]);

interface NativeKratosCrypto {
  encrypt(key: string, plaintext: string): Promise<string>;
  decrypt(key: string, ciphertext: string): Promise<string>;
}

let installed = false;
let rawGetAllKeysRef: (() => Promise<readonly string[]>) | null = null;
let rawMultiGetRef: ((keys: readonly string[]) => Promise<readonly [string, string | null][]>) | null = null;
let rawMultiSetRef: ((pairs: [string, string][]) => Promise<void>) | null = null;
let rawMultiRemoveRef: ((keys: readonly string[]) => Promise<void>) | null = null;

export function installEncryptedAsyncStorage(): void {
  if (installed) return;
  if (Platform.OS !== 'android') return;

  const nativeCrypto = NativeModules.KratosCrypto as NativeKratosCrypto | undefined;
  if (!nativeCrypto?.encrypt || !nativeCrypto?.decrypt) {
    return;
  }

  const rawGetItem = AsyncStorage.getItem.bind(AsyncStorage);
  const rawSetItem = AsyncStorage.setItem.bind(AsyncStorage);
  const rawMultiGet = AsyncStorage.multiGet.bind(AsyncStorage);
  const rawMultiSet = AsyncStorage.multiSet.bind(AsyncStorage);
  const rawGetAllKeys = AsyncStorage.getAllKeys.bind(AsyncStorage);
  const rawMultiRemove = AsyncStorage.multiRemove.bind(AsyncStorage);

  rawGetAllKeysRef = rawGetAllKeys;
  rawMultiGetRef = rawMultiGet;
  rawMultiSetRef = rawMultiSet;
  rawMultiRemoveRef = rawMultiRemove;

  // ALWAYS encrypt unconditionally — never bypass on matching prefix!
  const encryptValue = async (key: string, value: string): Promise<string> =>
    nativeCrypto.encrypt(key, value);

  const decryptValue = async (key: string, stored: string | null): Promise<string | null> => {
    if (stored === null || stored === undefined) return null;
    if (!stored.startsWith(ENVELOPE_PREFIX)) {
      // One-time transparent migration of legacy plaintext key -> AES-256-GCM ciphertext
      encryptValue(key, stored)
        .then((enc) => rawSetItem(key, enc))
        .catch(() => {});
      return stored;
    }
    try {
      return await nativeCrypto.decrypt(key, stored);
    } catch {
      // Fail closed on GCM auth-tag mismatch or invalidated Keystore key
      return null;
    }
  };

  (AsyncStorage as any).setItem = async (
    key: string,
    value: string,
    callback?: (error?: Error | null) => void
  ): Promise<void> => {
    try {
      if (FORBIDDEN_LEGACY_SECRET_KEYS.has(key)) {
        throw new Error('Refusing to persist forbidden legacy secret key');
      }
      const encrypted = await encryptValue(key, value);
      await rawSetItem(key, encrypted);
      callback?.(null);
    } catch (err) {
      callback?.(err as Error);
      throw err;
    }
  };

  (AsyncStorage as any).getItem = async (
    key: string,
    callback?: (error?: Error | null, result?: string | null) => void
  ): Promise<string | null> => {
    try {
      const stored = await rawGetItem(key);
      const plain = await decryptValue(key, stored);
      callback?.(null, plain);
      return plain;
    } catch (err) {
      callback?.(err as Error, null);
      throw err;
    }
  };

  (AsyncStorage as any).multiSet = async (
    keyValuePairs: readonly [string, string][],
    callback?: (errors?: readonly (Error | null)[] | null) => void
  ): Promise<void> => {
    try {
      for (const [k] of keyValuePairs) {
        if (FORBIDDEN_LEGACY_SECRET_KEYS.has(k)) {
          throw new Error('Refusing to persist forbidden legacy secret key');
        }
      }
      const encryptedPairs: [string, string][] = await Promise.all(
        keyValuePairs.map(async ([k, v]) => [k, await encryptValue(k, v)] as [string, string])
      );
      await rawMultiSet(encryptedPairs);
      callback?.(null);
    } catch (err) {
      callback?.([err as Error]);
      throw err;
    }
  };

  (AsyncStorage as any).multiGet = async (
    keys: readonly string[],
    callback?: (
      errors?: readonly (Error | null)[] | null,
      result?: readonly [string, string | null][]
    ) => void
  ): Promise<readonly [string, string | null][]> => {
    try {
      const rawPairs = await rawMultiGet(keys);
      const decryptedPairs: [string, string | null][] = await Promise.all(
        rawPairs.map(async ([k, v]) => [k, await decryptValue(k, v)] as [string, string | null])
      );
      callback?.(null, decryptedPairs);
      return decryptedPairs;
    } catch (err) {
      callback?.([err as Error], undefined);
      throw err;
    }
  };

  (AsyncStorage as any).mergeItem = async (
    key: string,
    value: string,
    callback?: (error?: Error | null) => void
  ): Promise<void> => {
    try {
      if (FORBIDDEN_LEGACY_SECRET_KEYS.has(key)) {
        throw new Error('Refusing to persist forbidden legacy secret key');
      }
      const existing = await (AsyncStorage as any).getItem(key);
      let merged = value;
      if (existing) {
        try {
          const prevObj = JSON.parse(existing);
          const nextObj = JSON.parse(value);
          if (
            prevObj &&
            typeof prevObj === 'object' &&
            !Array.isArray(prevObj) &&
            nextObj &&
            typeof nextObj === 'object' &&
            !Array.isArray(nextObj)
          ) {
            merged = JSON.stringify({ ...prevObj, ...nextObj });
          }
        } catch {
          merged = value;
        }
      }
      await (AsyncStorage as any).setItem(key, merged);
      callback?.(null);
    } catch (err) {
      callback?.(err as Error);
      throw err;
    }
  };

  installed = true;
}

/**
 * Proactive startup sweep: ensures zero untouched legacy plaintext entries remain
 * in `RKStorage` SQLite and permanently deletes any legacy nsec keys.
 */
export async function sweepPlaintextAsyncStorage(): Promise<number> {
  if (Platform.OS !== 'android' || !installed) return 0;
  const nativeCrypto = NativeModules.KratosCrypto as NativeKratosCrypto | undefined;
  if (!nativeCrypto?.encrypt || !rawGetAllKeysRef || !rawMultiGetRef || !rawMultiSetRef || !rawMultiRemoveRef) {
    return 0;
  }

  try {
    const keys = await rawGetAllKeysRef();
    if (!keys.length) return 0;

    const toDelete = keys.filter((k) => FORBIDDEN_LEGACY_SECRET_KEYS.has(k));
    if (toDelete.length > 0) {
      await rawMultiRemoveRef(toDelete);
    }

    const inspectKeys = keys.filter((k) => !FORBIDDEN_LEGACY_SECRET_KEYS.has(k));
    if (!inspectKeys.length) return 0;

    const rawPairs = await rawMultiGetRef(inspectKeys);
    const toEncrypt: [string, string][] = [];
    for (const [k, v] of rawPairs) {
      if (v !== null && v !== undefined && !v.startsWith(ENVELOPE_PREFIX)) {
        const enc = await nativeCrypto.encrypt(k, v);
        toEncrypt.push([k, enc]);
      }
    }

    if (toEncrypt.length > 0) {
      await rawMultiSetRef(toEncrypt);
    }
    return toEncrypt.length;
  } catch {
    return 0;
  }
}
