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
import {
  safeJsonParse,
  sanitizeText,
  securityRateLimiter,
} from '../../utils/security';

export const SPELLBOUND_SCHEMA_V1 = 'spellbound.runstr.workout.v1';
const IMPORT_LEDGER_KEY = '@kratos:spellbound_import_ledger_v1';
const MAX_PAYLOAD_BYTES = 65_536;
const MAX_LEDGER_ENTRIES = 5000;
const MIN_VALID_UNIX_SEC = 1577836800; // 2020-01-01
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
    // Keep ledger bounded to prevent unbounded storage growth
    const arr = Array.from(ledger);
    const bounded = arr.length > MAX_LEDGER_ENTRIES ? arr.slice(-MAX_LEDGER_ENTRIES) : arr;
    await AsyncStorage.setItem(IMPORT_LEDGER_KEY, JSON.stringify(bounded));
  }

  async getImportedCount(): Promise<number> {
    const ledger = await this.readLedger();
    return ledger.size;
  }

  async importJsonPayload(rawJson: string): Promise<SpellboundImportOutcome> {
    if (!securityRateLimiter.allow('spellbound_import', 15, 60_000)) {
      return { status: 'REJECTED_INVALID', reason: 'Too many import attempts — wait a moment.' };
    }
    if (typeof rawJson !== 'string' || rawJson.length === 0 || rawJson.length > MAX_PAYLOAD_BYTES) {
      return { status: 'REJECTED_INVALID', reason: 'Payload empty or exceeds 64 KB safety limit' };
    }
    const parsed = safeJsonParse<any>(rawJson, MAX_PAYLOAD_BYTES);
    if (!parsed || typeof parsed !== 'object') {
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
    const maxValidUnixSec = Math.floor(Date.now() / 1000) + 86_400;
    if (
      !bundle.origin ||
      !Number.isFinite(bundle.started_at_sec) ||
      bundle.started_at_sec < MIN_VALID_UNIX_SEC ||
      bundle.started_at_sec > maxValidUnixSec
    ) {
      return { status: 'REJECTED_INVALID', reason: 'Missing origin or out-of-range started_at_sec' };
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
    const startMs = Math.trunc(bundle.started_at_sec) * 1000;
    const durationSec = Math.min(604_800, Math.max(0, Math.round(Number(bundle.moving_sec) || 0)));
    const endMs = startMs + durationSec * 1000;
    const distanceMeters = Math.min(500_000, Math.max(0, Number(bundle.distance_meters) || 0));

    const savedId = await localWorkoutStorageService.saveSpellboundWorkout({
      workoutUuid: uuid,
      type: mappedType,
      startTime: new Date(startMs).toISOString(),
      endTime: new Date(endMs).toISOString(),
      duration: durationSec,
      distance: distanceMeters,
      elevation:
        bundle.elevation_gain_m !== undefined && Number.isFinite(bundle.elevation_gain_m)
          ? Math.min(30_000, Math.max(0, bundle.elevation_gain_m))
          : undefined,
      elevationLoss:
        bundle.elevation_loss_m !== undefined && Number.isFinite(bundle.elevation_loss_m)
          ? Math.min(30_000, Math.max(0, bundle.elevation_loss_m))
          : undefined,
      steps:
        bundle.total_steps && Number.isFinite(bundle.total_steps) && bundle.total_steps > 0
          ? Math.min(500_000, Math.round(bundle.total_steps))
          : undefined,
      heartRateAvg:
        bundle.avg_hr_bpm && Number.isFinite(bundle.avg_hr_bpm) && bundle.avg_hr_bpm > 20
          ? Math.min(250, Math.round(bundle.avg_hr_bpm))
          : undefined,
      notes: sanitizeText(bundle.title, 500) || undefined,
      origin: sanitizeText(bundle.origin, 64) || 'spellboundos',
      sensorProvenance: sanitizeText(bundle.sensor_provenance, 64) || undefined,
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
    const safeTags = Array.isArray(draft.tags) ? draft.tags.slice(0, 128) : [];
    const getTag = (name: string) => safeTags.find((t) => Array.isArray(t) && t[0] === name);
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
    const durationSec = Math.min(604_800, parseHmsDuration(getTag('duration')?.[1] || '0'));
    const distTag = getTag('distance');
    const distVal = Number(distTag?.[1] || 0);
    const distUnit = (distTag?.[2] || 'km').toLowerCase();
    const rawDistanceMeters =
      Number.isFinite(distVal) && distVal > 0
        ? distUnit === 'mi'
          ? distVal * 1609.34
          : distUnit === 'm'
          ? distVal
          : distVal * 1000
        : 0;
    const distanceMeters = Math.min(500_000, Math.max(0, rawDistanceMeters));

    const avgHrRaw = Number(getTag('avg_hr')?.[1] || 0);
    const origin = sanitizeText(getTag('client')?.[1], 64) || 'spellboundos';
    const title = sanitizeText(getTag('title')?.[1], 200) || undefined;

    const maxValidUnixSec = Math.floor(Date.now() / 1000) + 86_400;
    const safeCreatedAt =
      Number.isFinite(draft.created_at) &&
      draft.created_at >= MIN_VALID_UNIX_SEC &&
      draft.created_at <= maxValidUnixSec
        ? Math.trunc(draft.created_at)
        : Math.floor(Date.now() / 1000);
    const startMs = safeCreatedAt * 1000;
    const endMs = startMs + durationSec * 1000;

    const savedId = await localWorkoutStorageService.saveSpellboundWorkout({
      workoutUuid: uuid,
      type: mappedType,
      startTime: new Date(startMs).toISOString(),
      endTime: new Date(endMs).toISOString(),
      duration: durationSec,
      distance: distanceMeters,
      heartRateAvg: Number.isFinite(avgHrRaw) && avgHrRaw > 20 ? Math.min(250, Math.round(avgHrRaw)) : undefined,
      notes: sanitizeText(draft.content, 500) || title,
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
