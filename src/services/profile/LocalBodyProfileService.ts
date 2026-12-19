/**
 * LocalBodyProfileService - Strictly on-device, hardware-encrypted biometric profile vault.
 *
 * HARD PRIVACY RULE:
 * - Stored EXCLUSIVELY in AndroidKeyStore AES-256-GCM (`encryptedVaultService`).
 * - NEVER written to Nostr (kind 0, kind 1301, kind 30078 NIP-44 backups, or any relay).
 * - NEVER transmitted over the network or BLE link (only derived workout calories travel).
 * - Erased cleanly on Delete Account or explicit user wipe.
 */

import { encryptedVaultService } from '../native/EncryptedVaultService';
import {
  computeBodyProfileIndices,
  validateBodyProfile,
  type BodyProfileIndices,
  type LocalBodyProfile,
  type LocalBodyProfileInput,
} from '../../utils/bodyProfileMetrics';

export const LOCAL_BODY_PROFILE_VAULT_KEY = 'kratos_body_profile_local_only_v1';

type ProfileListener = (
  profile: LocalBodyProfile | null,
  indices: BodyProfileIndices | null
) => void;

class LocalBodyProfileService {
  private static instance: LocalBodyProfileService;
  private cachedProfile: LocalBodyProfile | null = null;
  private cachedIndices: BodyProfileIndices | null = null;
  private loaded = false;
  private listeners = new Set<ProfileListener>();

  private constructor() {}

  static getInstance(): LocalBodyProfileService {
    if (!LocalBodyProfileService.instance) {
      LocalBodyProfileService.instance = new LocalBodyProfileService();
    }
    return LocalBodyProfileService.instance;
  }

  private notify(): void {
    for (const listener of this.listeners) {
      try {
        listener(this.cachedProfile, this.cachedIndices);
      } catch {
        // Isolate subscriber errors
      }
    }
  }

  subscribe(listener: ProfileListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getCachedProfile(): LocalBodyProfile | null {
    return this.cachedProfile;
  }

  getCachedIndices(): BodyProfileIndices | null {
    return this.cachedIndices;
  }

  async load(force: boolean = false): Promise<LocalBodyProfile | null> {
    if (this.loaded && !force) {
      return this.cachedProfile;
    }
    try {
      const stored = await encryptedVaultService.readJson<LocalBodyProfile>(
        LOCAL_BODY_PROFILE_VAULT_KEY
      );
      if (stored && validateBodyProfile(stored).valid) {
        this.cachedProfile = {
          weightKg: stored.weightKg,
          heightCm: stored.heightCm,
          ageYears: stored.ageYears,
          sex: stored.sex,
          updatedAt: typeof stored.updatedAt === 'number' ? stored.updatedAt : Date.now(),
        };
        this.cachedIndices = computeBodyProfileIndices(this.cachedProfile);
      } else {
        this.cachedProfile = null;
        this.cachedIndices = null;
      }
      this.loaded = true;
      this.notify();
      return this.cachedProfile;
    } catch (error) {
      console.warn('[LocalBodyProfile] Failed to read encrypted local profile:', error);
      this.cachedProfile = null;
      this.cachedIndices = null;
      return null;
    }
  }

  async save(input: LocalBodyProfileInput): Promise<{
    profile: LocalBodyProfile;
    indices: BodyProfileIndices;
  }> {
    const check = validateBodyProfile(input);
    if (!check.valid) {
      const firstErr = Object.values(check.errors)[0] || 'Invalid body profile';
      throw new Error(firstErr);
    }

    const profile: LocalBodyProfile = {
      weightKg: Math.round(input.weightKg * 10) / 10,
      heightCm: Math.round(input.heightCm * 10) / 10,
      ageYears: Math.round(input.ageYears),
      sex: input.sex,
      updatedAt: Date.now(),
    };

    await encryptedVaultService.writeJson(LOCAL_BODY_PROFILE_VAULT_KEY, profile);
    this.cachedProfile = profile;
    this.cachedIndices = computeBodyProfileIndices(profile);
    this.loaded = true;
    this.notify();
    return { profile, indices: this.cachedIndices };
  }

  async clear(): Promise<void> {
    await encryptedVaultService.deleteItem(LOCAL_BODY_PROFILE_VAULT_KEY);
    this.cachedProfile = null;
    this.cachedIndices = null;
    this.loaded = true;
    this.notify();
  }

  resetCache(): void {
    this.cachedProfile = null;
    this.cachedIndices = null;
    this.loaded = false;
  }
}

export const localBodyProfileService = LocalBodyProfileService.getInstance();
export default localBodyProfileService;
