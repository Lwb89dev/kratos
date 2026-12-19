/**
 * SpellboundWatchLinkService - Direct Kratos <-> SpellboundFit Companion <-> SpellboundOS Watch link
 *
 * Bridges live workout statistics (average speed, distance, calories burned, elapsed time,
 * pace, current speed, elevation gain) over local Android IPC (`content://dev.spellboundfit.watchlink`)
 * into SpellboundFit Companion's encrypted BLE channel for the Kratos / RUNSTR watch app.
 *
 * Privacy guarantee:
 * - Only workout telemetry crosses IPC/BLE.
 * - Personal body profile measurements (weight, height, age, sex, BMI) stay strictly on-device
 *   inside AndroidKeyStore and are NEVER transmitted to the watch or Nostr.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules, Platform } from 'react-native';

const WATCH_LINK_STREAM_KEY = '@kratos:spellbound_watch_link_stream_enabled';
const MIN_PUSH_INTERVAL_MS = 1400;

export interface CompanionWatchStatus {
  installed: boolean;
  bridgeAvailable: boolean;
  paired: boolean;
  connected: boolean;
  state: string;
  protocolVersion: number;
  watchBattery: number; // 0..100 or -1 unknown
  watchHeartRate: number; // bpm or -1 unknown
  watchAppActive: boolean;
}

export interface LiveWatchWorkoutPayload {
  active: boolean;
  paused: boolean;
  unitSystem: 'metric' | 'imperial';
  activityType: string;
  sportName?: string;
  durationSec: number;
  distanceMeters: number;
  avgSpeedKmh: number;
  currentSpeedKmh?: number;
  caloriesKcal: number;
  elevationGainMeters?: number;
  paceSecPerKm?: number;
  heartRateBpm?: number;
}

interface NativeKratosWatchLinkModule {
  getCompanionLinkStatus(): Promise<CompanionWatchStatus>;
  connectWatch(): Promise<CompanionWatchStatus>;
  openCompanionApp(): Promise<boolean>;
  setWatchLinkEnabled(enabled: boolean): Promise<boolean>;
  pushLiveWorkoutStats(payload: {
    active: boolean;
    paused: boolean;
    imperial: boolean;
    sport: number;
    sportName: string;
    durationSec: number;
    distanceMeters: number;
    avgSpeedX100: number;
    curSpeedX100: number;
    caloriesKcal: number;
    elevGainM: number;
    paceSecKm: number;
    hrBpm: number;
  }): Promise<boolean>;
  clearLiveWorkoutStats(): Promise<boolean>;
}

const NativeWatchLink: NativeKratosWatchLinkModule | undefined =
  NativeModules?.KratosWatchLink;

const OFFLINE_STATUS: CompanionWatchStatus = {
  installed: false,
  bridgeAvailable: false,
  paired: false,
  connected: false,
  state: 'not_installed',
  protocolVersion: 0,
  watchBattery: -1,
  watchHeartRate: -1,
  watchAppActive: false,
};

/** Maps Kratos / RUNSTR activity IDs to SpellboundOS SDK API-2 SB_SPORT_* codes. */
export function mapActivityToWatchSportCode(activityType: string): number {
  const norm = (activityType || '').toLowerCase().trim();
  switch (norm) {
    case 'running':
      return 1;
    case 'marathon':
    case 'fondo':
      return 2;
    case 'trail_running':
    case 'trail':
      return 3;
    case 'cycling':
    case 'road_cycling':
    case 'biking':
      return 4;
    case 'gravel':
      return 5;
    case 'mtb':
    case 'mountain_biking':
      return 6;
    case 'hiking':
    case 'trekking':
      return 7;
    case 'walking':
      return 8;
    case 'nordic_skiing':
    case 'cross_country_skiing':
      return 9;
    case 'ski_touring':
    case 'skialp':
      return 10;
    default:
      return 0;
  }
}

class SpellboundWatchLinkService {
  private streamEnabledCache: boolean | null = null;
  private lastPushMs = 0;
  private lastPausedState: boolean | null = null;

  async isWatchStreamEnabled(): Promise<boolean> {
    if (this.streamEnabledCache !== null) return this.streamEnabledCache;
    try {
      const stored = await AsyncStorage.getItem(WATCH_LINK_STREAM_KEY);
      this.streamEnabledCache = stored === null ? true : stored === 'true';
      if (Platform.OS === 'android' && NativeWatchLink) {
        await NativeWatchLink.setWatchLinkEnabled(this.streamEnabledCache).catch(() => {});
      }
      return this.streamEnabledCache;
    } catch {
      return true;
    }
  }

  async setWatchStreamEnabled(enabled: boolean): Promise<void> {
    this.streamEnabledCache = enabled;
    await AsyncStorage.setItem(WATCH_LINK_STREAM_KEY, enabled ? 'true' : 'false');
    if (Platform.OS === 'android' && NativeWatchLink) {
      await NativeWatchLink.setWatchLinkEnabled(enabled).catch(() => {});
    }
  }

  async getStatus(): Promise<CompanionWatchStatus> {
    if (Platform.OS !== 'android' || !NativeWatchLink) {
      return { ...OFFLINE_STATUS };
    }
    try {
      return await NativeWatchLink.getCompanionLinkStatus();
    } catch {
      return { ...OFFLINE_STATUS };
    }
  }

  async connectWatch(): Promise<CompanionWatchStatus> {
    if (Platform.OS !== 'android' || !NativeWatchLink) {
      return { ...OFFLINE_STATUS };
    }
    try {
      return await NativeWatchLink.connectWatch();
    } catch {
      return { ...OFFLINE_STATUS };
    }
  }

  async openCompanionApp(): Promise<boolean> {
    if (Platform.OS !== 'android' || !NativeWatchLink) {
      return false;
    }
    try {
      return await NativeWatchLink.openCompanionApp();
    } catch {
      return false;
    }
  }

  async pushWorkoutStats(
    payload: LiveWatchWorkoutPayload,
    force: boolean = false
  ): Promise<boolean> {
    if (Platform.OS !== 'android' || !NativeWatchLink) return false;
    if (!(await this.isWatchStreamEnabled())) return false;

    const now = Date.now();
    const stateFlipped = this.lastPausedState !== payload.paused;
    if (!force && !stateFlipped && now - this.lastPushMs < MIN_PUSH_INTERVAL_MS) {
      return false;
    }
    this.lastPushMs = now;
    this.lastPausedState = payload.paused;

    const safeInt = (value: number | undefined): number =>
      typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;

    try {
      return await NativeWatchLink.pushLiveWorkoutStats({
        active: payload.active,
        paused: payload.paused,
        imperial: payload.unitSystem === 'imperial',
        sport: mapActivityToWatchSportCode(payload.activityType),
        sportName: payload.sportName ?? payload.activityType,
        durationSec: safeInt(payload.durationSec),
        distanceMeters: safeInt(payload.distanceMeters),
        avgSpeedX100: safeInt((payload.avgSpeedKmh || 0) * 100),
        curSpeedX100: safeInt((payload.currentSpeedKmh || 0) * 100),
        caloriesKcal: safeInt(payload.caloriesKcal),
        elevGainM: safeInt(payload.elevationGainMeters),
        paceSecKm: safeInt(payload.paceSecPerKm),
        hrBpm: safeInt(payload.heartRateBpm),
      });
    } catch {
      return false;
    }
  }

  async clearWorkoutStats(): Promise<void> {
    this.lastPushMs = 0;
    this.lastPausedState = null;
    if (Platform.OS !== 'android' || !NativeWatchLink) return;
    try {
      await NativeWatchLink.clearLiveWorkoutStats();
    } catch {
      // ignore
    }
  }
}

export const spellboundWatchLinkService = new SpellboundWatchLinkService();
export default spellboundWatchLinkService;
