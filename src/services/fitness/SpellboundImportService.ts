/**
 * SpellboundImportService - Local-first SpellboundOS -> Kratos workout import bridge
 *
 * Implements the exact contract defined in SpellboundFit's `RunstrImportBridge.java`
 * and `docs/RUNSTR_INTEGRATION.md`:
 * - Supports `spellbound.runstr.workout.v1` JSON bundles (validates schema, RFC 4122 UUIDv4,
 *   and SHA-256 checksum over canonical fields)
 * - Supports unsigned local NIP-101e (kind 1301) draft JSON (`local_draft_only: true`)
 * - Strict deduplication by `workout_uuid` via persistent ledger
 * - Strictly local-only import (`syncedToNostr: false`): never auto-publishes to Nostr,
 *   competitions, or external servers without explicit user action inside Kratos.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { normalizeMovementActivityType } from '../../config/activities';
import type { WorkoutType } from '../../types/workout';
import localWorkoutStorageService from './LocalWorkoutStorageService';

export const SPELLBOUND_SCHEMA_V1 = 'spellbound.runstr.workout.v1';
const IMPORT_LEDGER_KEY = '@kratos:spellbound_import_ledger_v1';
const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface SpellboundWorkoutBundleV1 {
  schema: string;
  workout_uuid: string;
  origin: string;
  sensor_provenance?: string;
  exercise_type: string;
  title?: string;
  started_at_sec: number;
  moving_sec: number;
  distance_meters: number;
  total_steps?: number;
  avg_hr_bpm?: number;
  elevation_gain_m?: number;
  elevation_loss_m?: number;
  has_gps_route?: boolean;
  content_sha256: string;
}

export interface SpellboundNip101eDraft {
  kind: 1301;
  created_at: number;
  tags: string[][];
  content?: string;
  local_draft_only?: boolean;
}

export type SpellboundImportOutcome =
  | { status: 'IMPORTED_LOCAL'; workoutId: string; workoutUuid: string }
  | { status: 'DUPLICATE_UUID_SKIPPED'; workoutUuid: string }
  | { status: 'REJECTED_INVALID'; reason: string };

export async function computeSpellboundChecksum(
  bundle: Pick<
    SpellboundWorkoutBundleV1,
    | 'schema'
    | 'workout_uuid'
    | 'exercise_type'
    | 'started_at_sec'
    | 'moving_sec'
    | 'distance_meters'
    | 'total_steps'
  >
): Promise<string> {
  const uuid = (bundle.workout_uuid || '').trim().toLowerCase();
  const exercise = (bundle.exercise_type || 'other').trim().toLowerCase();
  const startedAt = Math.trunc(bundle.started_at_sec);
  const movingSec = Math.max(0, Math.trunc(bundle.moving_sec));
  const distMeters = Math.max(0, Number(bundle.distance_meters) || 0).toFixed(2);
  const totalSteps = Math.max(0, Math.trunc(bundle.total_steps || 0));

  const canonical = `${bundle.schema}|${uuid}|${exercise}|${startedAt}|${movingSec}|${distMeters}|${totalSteps}`;
  const digest = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    canonical
  );
  return digest.toLowerCase();
}

function parseHmsDuration(hms: string): number {
  const parts = hms.split(':').map((p) => Number(p));
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  const numeric = Number(hms);
  return Number.isFinite(numeric) ? Math.max(0, numeric) : 0;
}

class SpellboundImportService {
  private async readLedger(): Promise<Set<string>> {
    try {
      const raw = await AsyncStorage.getItem(IMPORT_LEDGER_KEY);
      if (!raw) return new Set();
      const parsed = JSON.parse(raw);
      return new Set(Array.isArray(parsed) ? parsed : []);
    } catch {
      return new Set();
    }
  }

  private async saveLedger(ledger: Set<string>): Promise<void> {
    await AsyncStorage.setItem(IMPORT_LEDGER_KEY, JSON.stringify(Array.from(ledger)));
  }

  async getImportedCount(): Promise<number> {
    const ledger = await this.readLedger();
    return ledger.size;
  }

  async importJsonPayload(rawJson: string): Promise<SpellboundImportOutcome> {
    let parsed: any;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      return { status: 'REJECTED_INVALID', reason: 'Malformed JSON payload' };
    }

    if (parsed && typeof parsed === 'object' && parsed.schema === SPELLBOUND_SCHEMA_V1) {
      return this.importBundleV1(parsed as SpellboundWorkoutBundleV1);
    }

    if (parsed && typeof parsed === 'object' && parsed.kind === 1301 && Array.isArray(parsed.tags)) {
      return this.importLocalNip101eDraft(parsed as SpellboundNip101eDraft);
    }

    return {
      status: 'REJECTED_INVALID',
      reason: 'Unsupported payload (expected spellbound.runstr.workout.v1 or local kind 1301 draft)',
    };
  }

  async importBundleV1(bundle: SpellboundWorkoutBundleV1): Promise<SpellboundImportOutcome> {
    const uuid = (bundle.workout_uuid || '').trim().toLowerCase();
    if (bundle.schema !== SPELLBOUND_SCHEMA_V1) {
      return { status: 'REJECTED_INVALID', reason: 'Invalid schema version' };
    }
    if (!UUID_V4_REGEX.test(uuid)) {
      return { status: 'REJECTED_INVALID', reason: 'Invalid RFC 4122 workout_uuid' };
    }
    if (!bundle.origin || !Number.isFinite(bundle.started_at_sec) || bundle.started_at_sec <= 0) {
      return { status: 'REJECTED_INVALID', reason: 'Missing origin or started_at_sec' };
    }

    const expectedChecksum = await computeSpellboundChecksum(bundle);
    const providedChecksum = (bundle.content_sha256 || '').trim().toLowerCase();
    if (providedChecksum !== expectedChecksum) {
      return { status: 'REJECTED_INVALID', reason: 'SHA-256 content checksum mismatch' };
    }

    const ledger = await this.readLedger();
    if (ledger.has(uuid)) {
      return { status: 'DUPLICATE_UUID_SKIPPED', workoutUuid: uuid };
    }

    const mappedType: WorkoutType =
      normalizeMovementActivityType(bundle.exercise_type) ?? 'other';
    const startMs = bundle.started_at_sec * 1000;
    const durationSec = Math.max(0, Math.round(bundle.moving_sec));
    const endMs = startMs + durationSec * 1000;
    const distanceMeters = Math.max(0, Number(bundle.distance_meters) || 0);

    const savedId = await localWorkoutStorageService.saveSpellboundWorkout({
      workoutUuid: uuid,
      type: mappedType,
      startTime: new Date(startMs).toISOString(),
      endTime: new Date(endMs).toISOString(),
      duration: durationSec,
      distance: distanceMeters,
      elevation: bundle.elevation_gain_m,
      elevationLoss: bundle.elevation_loss_m,
      steps: bundle.total_steps && bundle.total_steps > 0 ? bundle.total_steps : undefined,
      heartRateAvg: bundle.avg_hr_bpm && bundle.avg_hr_bpm > 0 ? bundle.avg_hr_bpm : undefined,
      notes: bundle.title || undefined,
      origin: bundle.origin,
      sensorProvenance: bundle.sensor_provenance,
    });

    ledger.add(uuid);
    await this.saveLedger(ledger);

    return {
      status: 'IMPORTED_LOCAL',
      workoutId: savedId,
      workoutUuid: uuid,
    };
  }

  async importLocalNip101eDraft(draft: SpellboundNip101eDraft): Promise<SpellboundImportOutcome> {
    const getTag = (name: string) => draft.tags.find((t) => t[0] === name);
    const uuid = (getTag('d')?.[1] || '').trim().toLowerCase();
    if (!UUID_V4_REGEX.test(uuid)) {
      return { status: 'REJECTED_INVALID', reason: 'Draft missing valid UUID in d tag' };
    }

    const ledger = await this.readLedger();
    if (ledger.has(uuid)) {
      return { status: 'DUPLICATE_UUID_SKIPPED', workoutUuid: uuid };
    }

    const exerciseRaw = getTag('exercise')?.[1] || 'other';
    const mappedType: WorkoutType = normalizeMovementActivityType(exerciseRaw) ?? 'other';
    const durationSec = parseHmsDuration(getTag('duration')?.[1] || '0');
    const distTag = getTag('distance');
    const distVal = Number(distTag?.[1] || 0);
    const distUnit = (distTag?.[2] || 'km').toLowerCase();
    const distanceMeters =
      Number.isFinite(distVal) && distVal > 0
        ? distUnit === 'mi'
          ? distVal * 1609.34
          : distUnit === 'm'
          ? distVal
          : distVal * 1000
        : 0;

    const avgHrRaw = Number(getTag('avg_hr')?.[1] || 0);
    const origin = getTag('client')?.[1] || 'spellboundos';
    const title = getTag('title')?.[1] || undefined;

    const startMs = (draft.created_at || Math.floor(Date.now() / 1000)) * 1000;
    const endMs = startMs + durationSec * 1000;

    const savedId = await localWorkoutStorageService.saveSpellboundWorkout({
      workoutUuid: uuid,
      type: mappedType,
      startTime: new Date(startMs).toISOString(),
      endTime: new Date(endMs).toISOString(),
      duration: durationSec,
      distance: distanceMeters,
      heartRateAvg: Number.isFinite(avgHrRaw) && avgHrRaw > 0 ? avgHrRaw : undefined,
      notes: draft.content || title,
      origin,
    });

    ledger.add(uuid);
    await this.saveLedger(ledger);

    return {
      status: 'IMPORTED_LOCAL',
      workoutId: savedId,
      workoutUuid: uuid,
    };
  }
}

export const spellboundImportService = new SpellboundImportService();
export default spellboundImportService;
