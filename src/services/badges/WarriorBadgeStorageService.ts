/**
 * WarriorBadgeStorageService — Encrypted-at-rest monotonic unlock ledger
 *
 * Stores unlocked Warrior Badges inside Kratos's hardware-backed AndroidKeyStore
 * AES-256-GCM vault (`kratos_warrior_badges_v1`), keyed per account across sign-out,
 * and reconciled monotonically from local GPS, SpellboundOS, and RUNSTR/Kratos
 * imported kind 1301 workouts so earned achievements are NEVER lost.
 */

import { encryptedVaultService } from '../native/EncryptedVaultService';
import LocalWorkoutStorageService from '../fitness/LocalWorkoutStorageService';
import {
  mergePersistedBadgeUnlocks,
  reconcileWarriorBadges,
  type PersistedBadgeUnlock,
  type WarriorBadgeReconcileResult,
} from './WarriorBadgeEngine';

export const WARRIOR_BADGES_VAULT_KEY = 'kratos_warrior_badges_v1';

const badgeStashKey = (hexPubkey: string) =>
  `kratos_badges_stash_${hexPubkey.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 64)}`;

class WarriorBadgeStorageServiceClass {
  private cache: PersistedBadgeUnlock[] | null = null;

  async getUnlocks(): Promise<PersistedBadgeUnlock[]> {
    if (this.cache) return [...this.cache];
    const stored = await encryptedVaultService.readJson<PersistedBadgeUnlock[]>(
      WARRIOR_BADGES_VAULT_KEY
    );
    const list = Array.isArray(stored) ? stored : [];
    this.cache = list;
    return [...list];
  }

  private async persistUnlocks(unlocks: PersistedBadgeUnlock[]): Promise<void> {
    await encryptedVaultService.writeJson(WARRIOR_BADGES_VAULT_KEY, unlocks);
    this.cache = [...unlocks];
  }

  resetCache(): void {
    this.cache = null;
  }

  /**
   * Reconciles all stored workouts (GPS + SpellboundOS + verified RUNSTR/Kratos 1301 imports)
   * against the persisted monotonic unlock ledger and persists any newly earned badges.
   */
  async syncWithLocalWorkouts(nowMs: number = Date.now()): Promise<WarriorBadgeReconcileResult> {
    const [workouts, existing] = await Promise.all([
      LocalWorkoutStorageService.getAllWorkouts(),
      this.getUnlocks(),
    ]);

    const result = reconcileWarriorBadges(workouts, existing, nowMs);
    if (result.newlyUnlocked.length > 0 || result.unlocks.length !== existing.length) {
      await this.persistUnlocks(result.unlocks);
    }
    return result;
  }

  /**
   * Monotonically merge restored badge unlocks (from NIP-44 encrypted kind 30078 backup).
   */
  async mergeRestoredUnlocks(incoming: PersistedBadgeUnlock[]): Promise<number> {
    if (!Array.isArray(incoming) || incoming.length === 0) return 0;
    const current = await this.getUnlocks();
    const merged = mergePersistedBadgeUnlocks(current, incoming);
    const added = Math.max(0, merged.length - current.length);
    await this.persistUnlocks(merged);
    return added;
  }

  /**
   * Update NIP-58 / sharing metadata for an unlocked badge without losing unlock timestamps.
   */
  async markBadgeNostrState(
    badgeId: string,
    patch: Partial<Pick<PersistedBadgeUnlock, 'nip58AwardEventId' | 'shownOnNostrProfile' | 'sharedAsNoteEventId'>>
  ): Promise<void> {
    const current = await this.getUnlocks();
    const idx = current.findIndex((u) => u.badgeId === badgeId);
    if (idx === -1) return;
    current[idx] = { ...current[idx], ...patch };
    await this.persistUnlocks(current);
  }

  /** Stash active account's badge unlocks into an encrypted per-account vault on sign-out. */
  async stashForSignOut(hexPubkey: string | null): Promise<void> {
    try {
      const current = await this.getUnlocks();
      if (hexPubkey && current.length > 0) {
        const key = badgeStashKey(hexPubkey);
        const existingStash =
          (await encryptedVaultService.readJson<PersistedBadgeUnlock[]>(key)) ?? [];
        const merged = mergePersistedBadgeUnlocks(current, existingStash);
        await encryptedVaultService.writeJson(key, merged);
      }
      if (hexPubkey || current.length === 0) {
        await encryptedVaultService.deleteItem(WARRIOR_BADGES_VAULT_KEY);
      }
    } catch (error) {
      console.warn('[WarriorBadgeStorage] stashForSignOut failed:', error);
    } finally {
      this.resetCache();
    }
  }

  /** Restore stashed badge unlocks on sign-in and merge monotonically. */
  async claimStashed(hexPubkey: string | null): Promise<void> {
    if (!hexPubkey) return;
    try {
      const key = badgeStashKey(hexPubkey);
      const stashed = (await encryptedVaultService.readJson<PersistedBadgeUnlock[]>(key)) ?? [];
      if (stashed.length === 0) return;
      const current = await this.getUnlocks();
      const merged = mergePersistedBadgeUnlocks(current, stashed);
      await this.persistUnlocks(merged);
      await encryptedVaultService.deleteItem(key);
    } catch (error) {
      console.warn('[WarriorBadgeStorage] claimStashed failed:', error);
    }
  }
}

export const WarriorBadgeStorageService = new WarriorBadgeStorageServiceClass();
