/**
 * RestoreService - Import encrypted workout data from Nostr relays
 *
 * Searches for kind 30078 events with "runstr-workout-backup" identifier.
 * Decrypts using NIP-44 and merges into local storage with deduplication.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import pako from 'pako';
import { GlobalNDKService } from '../nostr/GlobalNDKService';
import {
  NDKSubscriptionCacheUsage,
  type NDKEvent,
  type NDKFilter,
} from '@nostr-dev-kit/ndk';
import type { WorkoutBackupPayload } from './BackupService';
import { DEFAULT_BACKUP_RELAYS } from './BackupService';
import { LocalWorkoutStorageService } from '../fitness/LocalWorkoutStorageService';
import { mergeLegacyHabits, mergeLegacyJournal } from './legacyBackupLists';
import { UnifiedSigningService } from '../auth/UnifiedSigningService';
import type { LocalWorkout } from '../fitness/LocalWorkoutStorageService';
import { isValidHex64, safeJsonParse } from '../../utils/security';
import { normalizeActivityType } from '../../utils/activityInference';
import { WarriorBadgeStorageService } from '../badges/WarriorBadgeStorageService';

// Backup event kind
import {
  BACKUP_EVENT_KIND,
  BACKUP_D_TAG,
  MAX_DECOMPRESSED_BACKUP_BYTES,
  getChunkCount,
  fetchChunkWorkouts,
  safeGunzipToString,
  type WorkoutChunkPayload,
} from './backupChunks';
const AUTO_RESTORE_KEY = '@runstr:auto_restore_done';
const BACKUP_FETCH_TIMEOUT_MS = 8000;

/**
 * Bounded relay fetch for backup events (never hangs indefinitely when a relay
 * stalls or fails to emit EOSE).
 */
async function fetchEventsWithTimeout(
  ndk: Awaited<ReturnType<typeof GlobalNDKService.getInstance>>,
  filter: NDKFilter,
  timeoutMs: number = BACKUP_FETCH_TIMEOUT_MS
): Promise<Set<NDKEvent>> {
  const results = new Map<string, NDKEvent>();
  const sub = ndk.subscribe(filter, {
    closeOnEose: true,
    cacheUsage: NDKSubscriptionCacheUsage.ONLY_RELAY,
  });

  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      sub.removeAllListeners('event');
      sub.removeAllListeners('eose');
      sub.stop();
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    sub.on('event', (ev: NDKEvent) => {
      if (done) return;
      if (ev.id) results.set(ev.id, ev);
    });
    sub.once('eose', finish);
  });

  return new Set(results.values());
}

/**
 * Backup metadata from event tags (before decryption)
 */
export interface BackupMetadata {
  eventId: string;
  pubkey: string;
  createdAt: Date;
  workoutCount: number;
  habitCount: number;
  journalCount: number;
  dateRange: { oldest: string | null; newest: string | null };
  backupVersion: number;
  relayUrl: string;
}

/**
 * Decrypted backup data
 */
export interface DecryptedBackup {
  metadata: BackupMetadata;
  payload: WorkoutBackupPayload;
}

/**
 * Import result statistics
 */
export interface ImportResult {
  success: boolean;
  error?: string;
  workoutsImported: number;
  workoutsSkipped: number;
  habitsImported: number;
  habitsSkipped: number;
  journalImported: number;
  journalSkipped: number;
}

/**
 * Search result from relay
 */
export interface BackupSearchResult {
  found: boolean;
  backup?: DecryptedBackup;
  error?: string;
}

/**
 * RestoreService - Handles encrypted data import from Nostr
 */
export class RestoreService {
  private static instance: RestoreService;

  private constructor() {}

  static getInstance(): RestoreService {
    if (!RestoreService.instance) {
      RestoreService.instance = new RestoreService();
    }
    return RestoreService.instance;
  }

  /**
   * Search for backup events on specified relays
   */
  async searchForBackup(_relayUrls: string[] = DEFAULT_BACKUP_RELAYS): Promise<BackupSearchResult> {
    try {
      const signingService = UnifiedSigningService.getInstance();
      const signer = await signingService.getSigner();
      if (!signer) {
        return { found: false, error: 'Please log in before importing data' };
      }
      const user = await signer.user();
      const pubkey = user.pubkey;

      // The decrypt loop below already surfaces per-event errors naturally, so
      // we do not need a smoke-test encrypt/decrypt round-trip. The former
      // smoke test made two synchronous Amber intent round-trips on Android
      // which produced user prompts before any real work and frequently
      // failed under Amber's stateless NIP-44 semantics — breaking workout
      // import for all Amber users.
      console.log('[RestoreService] Searching for backup...');
      const ndk = await GlobalNDKService.getInstance();
      await GlobalNDKService.waitForMinimumConnection(1, 5000);

      // Filter for user's backup events
      // Request more than 1 in case some relays return truncated/corrupted events
      const filter: NDKFilter = {
        kinds: [BACKUP_EVENT_KIND],
        authors: [pubkey],
        '#d': [BACKUP_D_TAG],
        limit: 5,
      };

      // Fetch from relays with bounded timeout so stalled relays cannot hang Import Data
      const events = await fetchEventsWithTimeout(ndk, filter);

      if (events.size === 0) {
        console.log('[RestoreService] No backup found');
        return { found: false };
      }

      // Verify signature & author on every backup event before trusting or decrypting
      const expectedPubkey = pubkey.toLowerCase();
      const verifiedEvents = Array.from(events).filter((ev) => {
        if (!isValidHex64(ev.id) || ev.pubkey?.toLowerCase() !== expectedPubkey) return false;
        try {
          return ev.verifySignature(false) === true;
        } catch {
          return false;
        }
      });

      if (verifiedEvents.length === 0) {
        return { found: false };
      }

      // Sort by most recent first, then try each until one decrypts
      const eventsArray = verifiedEvents.sort(
        (a, b) => (b.created_at || 0) - (a.created_at || 0)
      );

      // NIP-44 requires at least 132 characters of base64 payload
      const MIN_NIP44_LENGTH = 132;
      let lastError = '';

      for (const event of eventsArray) {
        const contentLength = event.content?.length || 0;
        if (contentLength < MIN_NIP44_LENGTH) {
          console.warn(
            `[RestoreService] Skipping event ${event.id?.slice(0, 8)} — ` +
            `content too short for NIP-44 (${contentLength} chars, need ${MIN_NIP44_LENGTH}+)`
          );
          continue;
        }

        console.log(`[RestoreService] Trying backup event: ${event.id?.slice(0, 8)} (${contentLength} chars, created ${new Date((event.created_at || 0) * 1000).toISOString()})`);

        try {
          const decrypted = await this.decryptBackup(event);
          // v2 backups keep workouts in chunk events; v1 has them inline
          const chunkCount = getChunkCount(event);
          if (chunkCount > 0) {
            decrypted.payload.workouts = await fetchChunkWorkouts(
              { fetchEvents: (f) => fetchEventsWithTimeout(ndk, f) },
              pubkey,
              chunkCount,
              async (chunk) => (await this.decryptBackup(chunk)).payload as unknown as WorkoutChunkPayload
            );
          }
          // Derive counts & date range strictly from the decrypted payload (since plaintext tags are omitted)
          const workouts = Array.isArray(decrypted.payload.workouts) ? decrypted.payload.workouts : [];
          decrypted.metadata.workoutCount = workouts.length;
          decrypted.metadata.habitCount = decrypted.payload.habits?.length ?? 0;
          decrypted.metadata.journalCount = decrypted.payload.journal?.length ?? 0;
          if (workouts.length > 0) {
            const dates = workouts
              .map((w) => (typeof w.startTime === 'string' ? w.startTime.split('T')[0] : ''))
              .filter(Boolean)
              .sort();
            if (dates.length > 0) {
              decrypted.metadata.dateRange = {
                oldest: dates[0],
                newest: dates[dates.length - 1],
              };
            }
          }
          return { found: true, backup: decrypted };
        } catch (decryptError) {
          lastError = decryptError instanceof Error ? decryptError.message : String(decryptError);
          console.warn(
            `[RestoreService] Failed to decrypt event ${event.id?.slice(0, 8)}: ${lastError}`
          );
          // Try the next event
        }
      }

      // All events failed — surface the actual decrypt error
      return {
        found: false,
        error: `Found ${eventsArray.length} backup event(s) but none could be decrypted. ` +
          `Last error: ${lastError || 'unknown'}`,
      };
    } catch (error) {
      console.error('[RestoreService] Search failed:', error);
      return {
        found: false,
        error: error instanceof Error ? error.message : 'Search failed',
      };
    }
  }

  /**
   * Convert base64 string to Uint8Array (React Native compatible)
   */
  private base64ToUint8Array(base64: string): Uint8Array {
    // Strip whitespace/newlines that may be introduced during encrypt/decrypt
    let cleaned = base64.replace(/\s/g, '');
    // Ensure proper padding — some signers (e.g. Amber) strip trailing '='
    const remainder = cleaned.length % 4;
    if (remainder > 0) {
      cleaned += '='.repeat(4 - remainder);
    }
    const binaryString = atob(cleaned);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    return bytes;
  }

  /**
   * Decrypt a backup event
   * Tries NIP-44 first, falls back to NIP-04 for older backups
   */
  /**
   * Restore the encrypted 30078 backup once per install, silently, on login.
   * Additive only — importWorkouts dedups against local history. Never throws.
   * Skipped for Amber: decrypting opens an Amber prompt, so those users
   * restore from Settings instead. Not stamped when relays are unreachable,
   * so an offline first launch retries next time.
   */
  async restoreInBackground(): Promise<void> {
    try {
      // External signers (Amber/Bunker) require explicit user approval for NIP-44 decrypt;
      // users restore manually from Settings -> Data & Backup -> Import Data.
      if (await AsyncStorage.getItem(AUTO_RESTORE_KEY)) return;
      return;
    } catch (error) {
      console.warn('[RestoreService] Auto-restore check skipped:', error);
    }
  }

  private async decryptBackup(event: NDKEvent): Promise<DecryptedBackup> {
    // Get signer via UnifiedSigningService (works for both nsec and Amber)
    const signingService = UnifiedSigningService.getInstance();
    const signer = await signingService.getSigner();

    if (!signer) {
      throw new Error('Not logged in');
    }

    // Parse metadata from tags
    const metadata = this.parseMetadata(event);

    // Enforce authenticated NIP-44 decryption only (zero legacy NIP-04 downgrade)
    const selfUser = await signer.user();
    const cleanContent = event.content.trim();
    const decryptedContent = await signer.decrypt(selfUser, cleanContent, 'nip44');

    // Check if content is gzip compressed (indicated by tag)
    const isCompressed = event.tags.some(
      (t) => t[0] === 'compression' && t[1] === 'gzip'
    );

    let jsonString: string;
    if (isCompressed) {
      try {
        // Decode base64 and decompress with streaming zip-bomb size cap (2 MB)
        const compressedBytes = this.base64ToUint8Array(decryptedContent);
        jsonString = safeGunzipToString(compressedBytes, MAX_DECOMPRESSED_BACKUP_BYTES);
      } catch (decompressErr) {
        if (
          decompressErr instanceof Error &&
          decompressErr.message.includes('safety limit')
        ) {
          throw decompressErr;
        }
        // Decrypted content might already be plain JSON (compression tag mismatch)
        jsonString = decryptedContent;
      }
    } else {
      // Legacy uncompressed backup (backwards compatibility)
      jsonString = decryptedContent;
    }

    const payload = safeJsonParse<WorkoutBackupPayload>(
      jsonString,
      MAX_DECOMPRESSED_BACKUP_BYTES
    );
    if (!payload || typeof payload !== 'object') {
      throw new Error('Decrypted backup payload is malformed or exceeds size limit');
    }

    return { metadata, payload };
  }

  /**
   * Parse metadata from event tags
   */
  private parseMetadata(event: NDKEvent): BackupMetadata {
    const tags = event.tags;

    // Helper to get tag value
    const getTagValue = (name: string): string | null => {
      const tag = tags.find((t) => t[0] === name);
      return tag ? tag[1] : null;
    };

    // Get date range
    const dateRangeTag = tags.find((t) => t[0] === 'date_range');
    const dateRange = dateRangeTag
      ? { oldest: dateRangeTag[1] || null, newest: dateRangeTag[2] || null }
      : { oldest: null, newest: null };

    return {
      eventId: event.id || '',
      pubkey: event.pubkey,
      createdAt: new Date((event.created_at || 0) * 1000),
      workoutCount: parseInt(getTagValue('workout_count') || '0', 10),
      habitCount: parseInt(getTagValue('habit_count') || '0', 10),
      journalCount: parseInt(getTagValue('journal_count') || '0', 10),
      dateRange,
      backupVersion: parseInt(getTagValue('backup_version') || '1', 10),
      relayUrl: 'multiple', // We don't track which relay specifically
    };
  }

  /**
   * Import backup data into local storage
   */
  async importBackup(backup: DecryptedBackup): Promise<ImportResult> {
    try {
      console.log('[RestoreService] Starting import...');

      const result: ImportResult = {
        success: true,
        workoutsImported: 0,
        workoutsSkipped: 0,
        habitsImported: 0,
        habitsSkipped: 0,
        journalImported: 0,
        journalSkipped: 0,
      };

      // Import workouts
      if (backup.payload.workouts.length > 0) {
        const workoutResult = await this.importWorkouts(backup.payload.workouts);
        result.workoutsImported = workoutResult.imported;
        result.workoutsSkipped = workoutResult.skipped;
      }

      // Import habits
      if (backup.payload.habits && backup.payload.habits.length > 0) {
        const habitResult = await mergeLegacyHabits(backup.payload.habits);
        result.habitsImported = habitResult.imported;
        result.habitsSkipped = habitResult.skipped;
      }

      // Import journal entries
      if (backup.payload.journal && backup.payload.journal.length > 0) {
        const journalResult = await mergeLegacyJournal(backup.payload.journal);
        result.journalImported = journalResult.imported;
        result.journalSkipped = journalResult.skipped;
      }

      // Import preferences (optional, don't overwrite if user has set them)
      if (backup.payload.preferences) {
        await this.importPreferences(backup.payload.preferences);
      }

      // Monotonically merge restored Warrior Badges & reconcile with restored workouts
      if (Array.isArray(backup.payload.warriorBadges) && backup.payload.warriorBadges.length > 0) {
        await WarriorBadgeStorageService.mergeRestoredUnlocks(backup.payload.warriorBadges).catch(
          () => {}
        );
      }
      await WarriorBadgeStorageService.syncWithLocalWorkouts().catch(() => {});

      console.log('[RestoreService] Import complete:', result);
      return result;
    } catch (error) {
      console.error('[RestoreService] Import failed:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Import failed',
        workoutsImported: 0,
        workoutsSkipped: 0,
        habitsImported: 0,
        habitsSkipped: 0,
        journalImported: 0,
        journalSkipped: 0,
      };
    }
  }

  /**
   * Import workouts with deduplication
   */
  private async importWorkouts(
    workouts: LocalWorkout[]
  ): Promise<{ imported: number; skipped: number }> {
    const workoutService = LocalWorkoutStorageService.getInstance();

    const existingWorkouts = await workoutService.getAllWorkouts();
    const existingIds = new Set(existingWorkouts.map((w) => w.id));
    const existingNostrIds = new Set(
      existingWorkouts.filter((w) => w.nostrEventId).map((w) => w.nostrEventId)
    );

    // Also create a fingerprint set for fallback matching
    const existingFingerprints = new Set(
      existingWorkouts.map((w) => this.getWorkoutFingerprint(w))
    );

    let imported = 0;
    let skipped = 0;

    for (const rawWorkout of workouts) {
      if (!rawWorkout || typeof rawWorkout !== 'object' || !rawWorkout.id) {
        skipped++;
        continue;
      }

      // Normalize legacy RUNSTR types ('run' -> 'running', 'bike' -> 'cycling', etc.)
      // and coerce non-string startTime/endTime safely so restored backups never crash History.
      const startTime =
        typeof rawWorkout.startTime === 'string'
          ? rawWorkout.startTime
          : rawWorkout.startTime
          ? new Date(rawWorkout.startTime as any).toISOString()
          : '';
      if (!startTime || Number.isNaN(Date.parse(startTime))) {
        skipped++;
        continue;
      }
      const normalizedType = rawWorkout.type
        ? normalizeActivityType(String(rawWorkout.type))
        : 'other';
      const workout: LocalWorkout = {
        ...rawWorkout,
        type: normalizedType === 'strength_training' ? 'strength' : normalizedType,
        startTime,
        endTime:
          typeof rawWorkout.endTime === 'string' && !Number.isNaN(Date.parse(rawWorkout.endTime))
            ? rawWorkout.endTime
            : new Date(Date.parse(startTime) + Math.max(rawWorkout.duration || 60, 60) * 1000).toISOString(),
      };

      const fingerprint = this.getWorkoutFingerprint(workout);
      const isDuplicate =
        existingIds.has(workout.id) ||
        (workout.nostrEventId && existingNostrIds.has(workout.nostrEventId)) ||
        existingFingerprints.has(fingerprint);

      if (isDuplicate) {
        skipped++;
        continue;
      }

      // Save the workout
      try {
        // Keep the backed-up record as-is: routing it through the 1301 import
        // path marked every restored run "On Nostr", published or not
        await workoutService.saveRestoredWorkout(workout);
        existingIds.add(workout.id);
        if (workout.nostrEventId) existingNostrIds.add(workout.nostrEventId);
        existingFingerprints.add(fingerprint);
        imported++;
      } catch (error) {
        console.warn('[RestoreService] Failed to import workout:', error);
        skipped++;
      }
    }

    return { imported, skipped };
  }

  /**
   * Create a fingerprint for workout matching (fallback deduplication)
   */
  private getWorkoutFingerprint(workout: LocalWorkout): string {
    // Match by normalized start minute + normalized type + distance (within 100m bucket)
    const startKey =
      typeof workout.startTime === 'string' ? workout.startTime.slice(0, 16) : '';
    const normType = workout.type ? normalizeActivityType(String(workout.type)) : 'other';
    const distanceBucket = workout.distance ? Math.round(workout.distance / 100) : 0;
    return `${startKey}_${normType}_${distanceBucket}`;
  }

  /**
   * Import preferences (only if not already set). Older backups also carry
   * charity and PPQ fields for features that no longer exist; they are ignored.
   */
  private async importPreferences(preferences: { unitSystem?: 'metric' | 'imperial' }): Promise<void> {
    if (preferences.unitSystem && !(await AsyncStorage.getItem('@runstr:unit_system'))) {
      await AsyncStorage.setItem('@runstr:unit_system', preferences.unitSystem);
    }
  }
}

export default RestoreService.getInstance();
