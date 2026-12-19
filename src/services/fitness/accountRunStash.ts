/**
 * Keeps each account's encrypted workouts on the phone across sign-out.
 *
 * Sign-out moves the active encrypted vault (`kratos_local_workouts_v2`) into
 * a per-account encrypted vault (`kratos_stash_<hex pubkey>`) via
 * AndroidKeyStore AES-256-GCM so the next person to sign in starts clean
 * without ever writing GPS tracks in plaintext. Signing back in with the same
 * key decrypts and restores the stashed workouts (and migrates any legacy
 * plaintext `local_workouts:<hex pubkey>` stash if present).
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ENCRYPTED_WORKOUTS_VAULT_KEY,
  LocalWorkoutStorageService,
  type LocalWorkout,
} from './LocalWorkoutStorageService';
import { encryptedVaultService } from '../native/EncryptedVaultService';
import { WarriorBadgeStorageService } from '../badges/WarriorBadgeStorageService';

const LEGACY_WORKOUTS_KEY = 'local_workouts';
const legacyStashKey = (hexPubkey: string) => `${LEGACY_WORKOUTS_KEY}:${hexPubkey}`;
const vaultStashKey = (hexPubkey: string) =>
  `kratos_stash_${hexPubkey.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 64)}`;

export const PER_ACCOUNT_FLAGS = [
  '@runstr:auto_restore_done',
  '@runstr:last_1301_backfill',
  'nostr_workout_import_completed',
  'nostr_workout_import_stats',
];

const parseLegacy = (raw: string | null): LocalWorkout[] | null => {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

/** Call before the keys are cleared. Never throws. */
export async function stashRunsForSignOut(hexPubkey: string | null): Promise<void> {
  try {
    let current = await encryptedVaultService.readJson<LocalWorkout[]>(
      ENCRYPTED_WORKOUTS_VAULT_KEY
    );
    // Also pick up any unmigrated legacy plaintext copy
    if (current === null) {
      const legacy = parseLegacy(await AsyncStorage.getItem(LEGACY_WORKOUTS_KEY));
      if (legacy === null) return; // unreadable: leave it in place, don't lose it
      current = legacy;
    }

    if (hexPubkey && current.length > 0) {
      const key = vaultStashKey(hexPubkey);
      const existingStash = (await encryptedVaultService.readJson<LocalWorkout[]>(key)) ?? [];
      const ids = new Set(current.map((w) => w.id));
      const merged = [...current, ...existingStash.filter((w) => !ids.has(w.id))];
      await encryptedVaultService.writeJson(key, merged);
    }

    if (hexPubkey || current.length === 0) {
      await encryptedVaultService.deleteItem(ENCRYPTED_WORKOUTS_VAULT_KEY);
      await AsyncStorage.multiRemove([LEGACY_WORKOUTS_KEY, ...PER_ACCOUNT_FLAGS]);
    }
    await WarriorBadgeStorageService.stashForSignOut(hexPubkey);
  } catch (error) {
    console.warn('[accountRunStash] stash failed:', error);
  } finally {
    LocalWorkoutStorageService.getInstance().resetCache();
  }
}

/** Call right after sign-in stores the hex pubkey. Never throws. */
export async function claimStashedRuns(hexPubkey: string | null): Promise<void> {
  if (!hexPubkey) return;
  try {
    const key = vaultStashKey(hexPubkey);
    const vaultStashed = (await encryptedVaultService.readJson<LocalWorkout[]>(key)) ?? [];
    const legacyRaw = await AsyncStorage.getItem(legacyStashKey(hexPubkey));
    const legacyStashed = parseLegacy(legacyRaw) ?? [];

    if (vaultStashed.length === 0 && legacyStashed.length === 0) return;

    const current =
      (await encryptedVaultService.readJson<LocalWorkout[]>(ENCRYPTED_WORKOUTS_VAULT_KEY)) ?? [];
    const ids = new Set(current.map((w) => w.id));
    const combinedStashed = [...vaultStashed, ...legacyStashed];
    const merged = [...current];
    for (const w of combinedStashed) {
      if (!ids.has(w.id)) {
        ids.add(w.id);
        merged.push(w);
      }
    }

    await encryptedVaultService.writeJson(ENCRYPTED_WORKOUTS_VAULT_KEY, merged);
    if (vaultStashed.length > 0) {
      await encryptedVaultService.deleteItem(key);
    }
    if (legacyRaw) {
      await AsyncStorage.removeItem(legacyStashKey(hexPubkey));
    }
    LocalWorkoutStorageService.getInstance().resetCache();
    await WarriorBadgeStorageService.claimStashed(hexPubkey);
  } catch (error) {
    console.warn('[accountRunStash] claim failed:', error);
  }
}
