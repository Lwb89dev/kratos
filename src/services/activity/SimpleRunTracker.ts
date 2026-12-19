/**
 * SimpleRunTracker - Clean, working run tracker following proven patterns
 *
 * Key Architecture Decisions:
 * 1. Simple JS timer - Always works, independent of GPS signal
 * 2. Hybrid duration - GPS-synced but falls back to JS when signal lost
 * 3. Single subscription - TaskManager only, no conflicts
 * 4. Post-processing - Calculate distance from stored points after run
 *
 * Inspired by: Junior dev's guide + working reference implementation
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { SplitTrackingService, type Split, type UnitSystem } from './SplitTrackingService';
import { CustomAlertManager as CustomAlert } from '../../components/ui/CustomAlert';
import TTSAnnouncementService from './TTSAnnouncementService';
import { BatteryOptimizationService } from './BatteryOptimizationService';
import {
  activateKeepAwakeAsync,
  deactivateKeepAwake,
} from 'expo-keep-awake';
import { encryptedVaultService } from '../native/EncryptedVaultService';
import { gpsHealthMonitor, type GPSHealthStatus } from './GPSHealthMonitor';
import { workoutRecovery } from './WorkoutRecovery';
import {
  aospLocationService,
  type AospLocationObject,
} from '../native/AospLocationService';
import { spellboundNotificationService } from '../native/SpellboundNotificationService';
import { spellboundWatchLinkService } from '../native/SpellboundWatchLinkService';
import { activityMetricsService } from './ActivityMetricsService';
import { filterIncomingAospLocations } from './SimpleRunTrackerTask';
import {
  formatPaceValue,
  formatSpeedValue,
  getActivityConfig,
  normalizeMovementActivityType,
  type MovementActivityType,
} from '../../config/activities';
import {
  computeAltitudeStats,
  inferTerrain,
  vincentyMeters,
  type RoutePoint,
  type TerrainType,
} from '../../utils/routeGeometry';

// Storage keys
// MEMORY-ONLY ARCHITECTURE: GPS points are NOT stored, only metrics for crash recovery
const SESSION_STATE_KEY = '@runstr:session_state';
const ACTIVE_METRICS_KEY = '@runstr:active_metrics'; // Periodic save: distance, duration, splits
const LAST_GPS_POINT_KEY = '@runstr:last_gps_point'; // Single point for background task filtering
const UNIT_PREFERENCE_KEY = '@runstr:unit_preference'; // User's km/miles preference

// Task name
export const SIMPLE_TRACKER_TASK = 'runstr-simple-tracker';

// Types
export interface GPSPoint {
  latitude: number;
  longitude: number;
  altitude?: number;
  timestamp: number;
  accuracy?: number;
  speed?: number;
}

export interface RunSession {
  id: string;
  activityType: MovementActivityType;
  startTime: number;
  endTime?: number;
  distance: number; // meters
  duration: number; // seconds
  pausedDuration: number; // seconds
  pauseCount: number;
  gpsPoints?: GPSPoint[]; // Last 100 points
  routePoints?: RoutePoint[]; // Full recorded 2D GPS track (encrypted at rest on-device)
  presetDistance?: number; // Optional race preset distance in meters
  splits?: Split[]; // Activity-specific distance splits (1km foot/snow, 5km bike)
  elevationGain?: number; // Total elevation gain D+ in meters
  elevationLoss?: number; // Total elevation loss D- in meters
  altitudeMin?: number; // Minimum altitude in meters
  altitudeMax?: number; // Maximum altitude in meters
  altitudeAvg?: number; // Average altitude in meters
  elevationProfile?: number[]; // Downsampled altitude sparkline
  terrain?: TerrainType; // Auto-inferred terrain classification
  currentSpeedKmh?: number; // Live speed in km/h
  avgSpeedKmh?: number; // Average speed in km/h
  maxSpeedKmh?: number; // Peak speed in km/h
}

interface SessionState {
  sessionId: string;
  activityType: string;
  isTracking: boolean;
  isPaused: boolean;
  startTime: number;
  pauseCount: number;
  presetDistance?: number; // Optional race preset distance in meters
  // SimpleDurationTracker state (for session recovery)
  trackerStartTime: number;
  trackerTotalPausedTime: number;
  trackerPauseStartTime: number;
  // GPS warm-up counter (read by SimpleRunTrackerTask, reset on new sessions)
  gpsPointCount?: number;
}

/**
 * Simple Duration Tracker (like Reference Implementation)
 * Just calculates: (now - startTime - pausedTime) / 1000
 * No GPS interference, no hybrid logic, no complexity
 */
class SimpleDurationTracker {
  private startTime: number = 0;
  private totalPausedTime: number = 0;
  private pauseStartTime: number = 0;

  start(startTime: number) {
    this.startTime = startTime;
    this.totalPausedTime = 0;
    this.pauseStartTime = 0;

    console.log(
      '[SimpleDurationTracker] Started - pure timestamp tracking (no timer)'
    );
  }

  stop() {
    console.log('[SimpleDurationTracker] Stopped');
  }

  pause() {
    this.pauseStartTime = Date.now();
    console.log('[SimpleDurationTracker] Paused');
  }

  resume() {
    if (this.pauseStartTime > 0) {
      const pauseDuration = Date.now() - this.pauseStartTime;
      this.totalPausedTime += pauseDuration;
      this.pauseStartTime = 0;
      console.log(
        `[SimpleDurationTracker] Resumed (paused for ${(
          pauseDuration / 1000
        ).toFixed(1)}s)`
      );
    }
  }

  /**
   * Get current duration in seconds
   * Pure timestamp calculation - works in foreground, background, across app restarts
   * No timer needed - just math!
   */
  getDuration(): number {
    // If paused, calculate frozen duration using pauseStartTime
    if (this.pauseStartTime > 0) {
      return Math.floor(
        (this.pauseStartTime - this.startTime - this.totalPausedTime) / 1000
      );
    }
    // Otherwise calculate from current time
    const now = Date.now();
    return Math.floor((now - this.startTime - this.totalPausedTime) / 1000);
  }

  getTotalPausedTime(): number {
    const currentPause =
      this.pauseStartTime > 0 ? Date.now() - this.pauseStartTime : 0;
    return Math.floor((this.totalPausedTime + currentPause) / 1000);
  }

  /**
   * Export tracker state for session persistence
   * Duration is calculated on-demand, no need to store it
   */
  exportState() {
    return {
      startTime: this.startTime,
      totalPausedTime: this.totalPausedTime,
      pauseStartTime: this.pauseStartTime,
    };
  }

  /**
   * Restore tracker state from saved session
   * Duration is calculated on-demand from timestamps, no timer needed
   */
  restoreState(state: {
    startTime: number;
    totalPausedTime: number;
    pauseStartTime: number;
  }) {
    this.startTime = state.startTime;
    this.totalPausedTime = state.totalPausedTime;
    this.pauseStartTime = state.pauseStartTime;

    console.log(
      '[SimpleDurationTracker] State restored - timestamp tracking active'
    );
  }
}

/**
 * SimpleRunTracker - Main tracking service
 */
export class SimpleRunTracker {
  private static instance: SimpleRunTracker;

  // Core state
  private sessionId: string | null = null;
  private activityType: MovementActivityType = 'running';
  private isTracking = false;
  private isPaused = false;
  private pauseCount = 0;
  private presetDistance: number | null = null; // Race preset distance in meters

  // Duration tracker (simple Date.now() calculation)
  private durationTracker = new SimpleDurationTracker();

  // Split tracker (1km for foot/snow, 5km for cycling disciplines)
  private splitTracker = new SplitTrackingService();

  // Start time
  private startTime: number = 0;

  // Native AOSP location subscription & notification throttle
  private locationUnsubscribe: (() => void) | null = null;
  private lastNotificationUpdateMs: number = 0;

  // MEMORY-ONLY ARCHITECTURE: GPS points stored in memory only, never persisted
  // Distance, elevation (D+/D-), and speed are calculated incrementally as points arrive
  private cachedGpsPoints: GPSPoint[] = []; // Last 100 points
  private recordedRoute: RoutePoint[] = []; // Full recorded 2D route track for live map & encrypted save
  private lastCursor: {
    lat: number;
    lon: number;
    heading?: number | null;
    accuracy?: number | null;
    altitude?: number | null;
  } | null = null;
  private lastGpsPoint: GPSPoint | null = null; // Last point for incremental distance
  private lastFilteredPoint: GPSPoint | null = null; // Stage-1 filter reference
  private runningDistance: number = 0; // Incrementally calculated distance (meters)
  private runningElevationGain: number = 0; // Incrementally calculated D+ (meters)
  private runningElevationLoss: number = 0; // Incrementally calculated D- (meters)
  private altitudeWindow: number[] = []; // Moving-average window for GPS altitude smoothing
  private lastSmoothedAltitude: number | null = null; // Smoothed altitude reference with hysteresis
  private currentSpeedKmh: number = 0; // Smoothed live speed (km/h)
  private maxSpeedKmh: number = 0; // Peak recorded speed (km/h)

  // Periodic metrics save for crash recovery (every 30 seconds)
  private metricsSaveInterval: NodeJS.Timeout | null = null;
  private readonly METRICS_SAVE_INTERVAL_MS = 30000; // Save metrics every 30 seconds

  // GPS health tracking for error recovery
  private lastGPSUpdate: number = Date.now();
  private isInGPSRecovery = false;
  private recoveryPointsSkipped = 0;
  private gpsFailureCount = 0;
  private lastGPSError: string | null = null;
  private lastGPSHealthStatus: GPSHealthStatus | null = null;

  // Auto-stop callback (for UI notification when preset distance reached)
  private autoStopCallback: (() => void) | null = null;

  // GPS Watchdog - detects and recovers from silent GPS failures
  // Increased restarts (100 vs 5) to handle aggressive Android battery management
  // Counter resets when GPS successfully receives points, allowing unlimited recovery
  private watchdogInterval: NodeJS.Timeout | null = null;
  private gpsRestartAttempts = 0;
  private readonly MAX_GPS_RESTARTS = 100; // Increased from 5 - resets on successful GPS
  // Platform-aware GPS timeout:
  // - Android (15s): GPS can silently die, needs faster watchdog detection
  // - iOS (30s): GPS is reliable but occasionally delivers in slightly delayed
  //   batches (12-16s apart) during background operation. The old 15s value
  //   caused false-positive watchdog triggers on iOS, each costing ~100m of
  //   distance due to the recovery cycle overhead.
  private readonly GPS_TIMEOUT_MS = 15000;
  private readonly WATCHDOG_CHECK_MS = 5000; // Check every 5 seconds

  // NOTE: Legacy silent microphone Audio.Recording keep-alive removed for privacy & security
  // (pure AOSP KratosLocationForegroundService + PARTIAL_WAKE_LOCK handles background survival).

  // Debug state for diagnostic UI (GPS death diagnosis)
  private debugState = {
    watchdogLastCheck: 0,
    recoverySuccesses: 0,
    recoveryFailures: 0,
    lastRecoveryError: null as string | null,
    totalPointsReceived: 0,
    lastPointAccuracy: 0,
  };

  private constructor() {
    console.log('[SimpleRunTracker] Initialized');
  }

  static getInstance(): SimpleRunTracker {
    if (!SimpleRunTracker.instance) {
      SimpleRunTracker.instance = new SimpleRunTracker();
    }
    return SimpleRunTracker.instance;
  }

  /**
   * Start tracking - INSTANT UI RESPONSE (like reference implementation)
   * Sets state immediately, GPS initializes in background
   * @param activityType - Type of activity (running, walking, cycling)
   * @param presetDistance - Optional race preset distance in meters (for auto-stop)
   */
  async startTracking(
    activityType: MovementActivityType,
    presetDistance?: number,
    initialFix?: {
      lat: number;
      lon: number;
      alt?: number | null;
      acc?: number | null;
      heading?: number | null;
    } | null
  ): Promise<boolean> {
    // CRITICAL FIX: Guard against double-calls that would reset distance
    if (this.isTracking) {
      console.warn(
        '[SimpleRunTracker] ⚠️ Already tracking, ignoring startTracking call to prevent distance reset'
      );
      return true; // Return true since we're already tracking
    }

    const activityConfig = getActivityConfig(activityType);

    // INSTANT: Set state immediately (no await blocking)
    this.sessionId = `kratos_${activityConfig.id}_${Date.now()}`;
    this.activityType = activityConfig.id;
    this.startTime = Date.now();
    this.isTracking = true;
    this.isPaused = false;
    this.pauseCount = 0;
    this.presetDistance = presetDistance || null;

    // MEMORY-ONLY ARCHITECTURE: Reset GPS state for new session
    this.cachedGpsPoints = [];
    this.recordedRoute = [];
    this.lastCursor = null;
    if (
      initialFix &&
      Number.isFinite(initialFix.lat) &&
      Number.isFinite(initialFix.lon) &&
      (initialFix.lat !== 0 || initialFix.lon !== 0)
    ) {
      this.lastCursor = {
        lat: initialFix.lat,
        lon: initialFix.lon,
        heading: initialFix.heading,
        accuracy: initialFix.acc,
        altitude: initialFix.alt,
      };
      this.recordedRoute.push({
        lat: initialFix.lat,
        lon: initialFix.lon,
        alt:
          initialFix.alt !== null &&
          initialFix.alt !== undefined &&
          Number.isFinite(initialFix.alt)
            ? Math.round(initialFix.alt * 10) / 10
            : undefined,
        ts: this.startTime,
        acc:
          initialFix.acc !== null && initialFix.acc !== undefined
            ? Math.round(initialFix.acc)
            : undefined,
      });
    }
    this.lastGpsPoint = null;
    this.lastFilteredPoint = null;
    this.runningDistance = 0;
    this.runningElevationGain = 0;
    this.runningElevationLoss = 0;
    this.altitudeWindow = [];
    this.lastSmoothedAltitude = null;
    this.currentSpeedKmh = 0;
    this.maxSpeedKmh = 0;
    this.lastNotificationUpdateMs = 0;

    // Reset debug state for new session
    this.resetDebugState();

    // Reset GPS health monitor for new session
    gpsHealthMonitor.reset();
    this.lastGPSHealthStatus = null;

    try {
      await activateKeepAwakeAsync('gps-tracking');
    } catch (error) {
      console.warn('[SimpleRunTracker] Keep-awake activation failed:', error);
    }

    // INSTANT: Start timer immediately
    this.durationTracker.start(this.startTime);

    // Enable split tracking for ALL movement activities using activity-specific interval
    let unitSystem: UnitSystem = 'metric';
    try {
      const stored = await AsyncStorage.getItem(UNIT_PREFERENCE_KEY);
      if (stored === 'imperial' || stored === 'metric') {
        unitSystem = stored;
      }
    } catch {
      // Default to metric
    }
    this.splitTracker.start(
      this.startTime,
      unitSystem,
      activityConfig.splitIntervalMeters
    );

    // Ensure SpellboundOS-compatible notification channels exist & post interactive watch control card
    spellboundNotificationService
      .ensureReady()
      .then(() => this.syncWatchControlNotification())
      .catch(() => {});

    // Background AOSP GPS initialization (non-blocking)
    this.initializeGPS(this.activityType).catch((error) => {
      console.error('[SimpleRunTracker] AOSP GPS initialization failed:', error);
    });

    // Start watchdog to detect and recover from GPS failures
    this.startWatchdog();

    // Start periodic metrics save for crash recovery
    this.startMetricsSave();

    // Start WorkoutRecovery checkpointing (saves every 30 seconds)
    workoutRecovery.startCheckpointing(
      this.sessionId!,
      this.activityType,
      this.startTime,
      () => ({
        distance: this.runningDistance,
        duration: this.durationTracker.getDuration(),
        pausedDuration: this.durationTracker.getTotalPausedTime(),
        gpsPoints: this.cachedGpsPoints,
      })
    );

    return true;
  }

  /**
   * Handle raw AOSP GPS batch from native LocationManager foreground service
   */
  private handleIncomingAospLocations(locations: AospLocationObject[]): void {
    if (!this.isTracking || this.isPaused || locations.length === 0) return;

    // Heartbeat for watchdog
    AsyncStorage.setItem('@runstr:last_gps_time', Date.now().toString()).catch(() => {});

    const { validPoints, lastValidPoint } = filterIncomingAospLocations(
      locations,
      this.activityType,
      this.lastFilteredPoint
    );
    if (lastValidPoint) {
      this.lastFilteredPoint = lastValidPoint;
    }
    if (validPoints.length === 0) return;

    this.appendGpsPointsToCache(validPoints);
    this.incrementPointsReceived(
      validPoints.length,
      validPoints[validPoints.length - 1]?.accuracy
    );
    this.resetGPSRestartCounter();
  }

  private recordVisualRoutePoint(loc: AospLocationObject): void {
    if (!this.isTracking || this.isPaused) return;
    const { latitude, longitude, altitude, accuracy, speed } = loc.coords;
    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      (latitude === 0 && longitude === 0)
    ) {
      return;
    }
    if (accuracy !== null && accuracy !== undefined && accuracy > 65) {
      return;
    }
    const ts = loc.timestamp || Date.now();
    const prev = this.recordedRoute[this.recordedRoute.length - 1];
    const shouldAppend =
      !prev ||
      vincentyMeters(prev.lat, prev.lon, latitude, longitude) >= 2.0 ||
      ts - prev.ts >= 4000;
    if (!shouldAppend) return;

    const MAX_ROUTE_POINTS = 12000;
    if (this.recordedRoute.length >= MAX_ROUTE_POINTS) {
      this.recordedRoute = this.recordedRoute.filter((_, idx) => idx % 2 === 0);
    }
    this.recordedRoute.push({
      lat: latitude,
      lon: longitude,
      alt:
        altitude !== null && altitude !== undefined && Number.isFinite(altitude)
          ? Math.round(altitude * 10) / 10
          : undefined,
      ts,
      spd:
        speed !== null && speed !== undefined && Number.isFinite(speed) && speed >= 0
          ? Math.round(speed * 100) / 100
          : undefined,
      acc: accuracy !== null && accuracy !== undefined ? Math.round(accuracy) : undefined,
    });
  }

  /**
   * Subscribe to native AOSP LocationManager stream and drain any buffered background points
   */
  private attachNativeLocationListener(): void {
    if (this.locationUnsubscribe) {
      this.locationUnsubscribe();
      this.locationUnsubscribe = null;
    }
    this.locationUnsubscribe = aospLocationService.subscribe((loc) => {
      this.lastCursor = {
        lat: loc.coords.latitude,
        lon: loc.coords.longitude,
        heading: loc.coords.heading,
        accuracy: loc.coords.accuracy,
        altitude: loc.coords.altitude,
      };
      this.recordVisualRoutePoint(loc);
      this.handleIncomingAospLocations([loc]);
    });
  }

  /**
   * Drain GPS points buffered by the native foreground service while JS was backgrounded
   */
  async syncBufferedLocations(): Promise<void> {
    if (!this.isTracking) return;
    try {
      const buffered = await aospLocationService.drainBufferedLocations();
      if (buffered.length > 0) {
        this.handleIncomingAospLocations(buffered);
      }
    } catch (error) {
      console.warn('[SimpleRunTracker] Failed to drain buffered AOSP locations:', error);
    }
  }

  /**
   * Initialize pure AOSP GPS in background (zero Google Play Services)
   */
  private async initializeGPS(activityType: MovementActivityType): Promise<void> {
    try {
      const activity = getActivityConfig(activityType);
      console.log(`[SimpleRunTracker] Initializing AOSP GPS for ${activity.label}...`);

      const fgGranted = await aospLocationService.hasForegroundPermission();
      const bgGranted = await aospLocationService.hasBackgroundPermission();
      console.log(`[GPS-DIAG] AOSP permissions — fg: ${fgGranted}, bg: ${bgGranted}`);

      if (Platform.OS === 'android') {
        try {
          const batteryService = BatteryOptimizationService.getInstance();
          const batteryStatus = await batteryService.checkBatteryOptimizationStatus();
          if (!batteryStatus.exempted) {
            await batteryService.requestBatteryOptimizationExemption();
          }
        } catch (e) {
          console.warn('[SimpleRunTracker] Battery optimization request failed:', e);
        }
      }

      if (await aospLocationService.isTracking()) {
        await aospLocationService.stopTracking();
      }

      await AsyncStorage.removeItem(LAST_GPS_POINT_KEY);
      await AsyncStorage.removeItem(ACTIVE_METRICS_KEY);
      await AsyncStorage.removeItem(SESSION_STATE_KEY);
      await this.saveSessionState();

      this.attachNativeLocationListener();

      await aospLocationService.startTracking({
        timeInterval: activity.gps.timeIntervalMs,
        distanceInterval: activity.gps.distanceIntervalM,
        notificationTitle: `Kratos — ${activity.label}`,
        notificationBody: 'Tracking via AOSP GPS...',
      });

      console.log('[SimpleRunTracker] ✅ AOSP GPS foreground service started');
    } catch (error) {
      console.error('[SimpleRunTracker] AOSP GPS initialization error:', error);
    }
  }

  /**
   * Pause tracking
   */
  async pauseTracking(): Promise<void> {
    if (!this.isTracking || this.isPaused) {
      console.warn(
        '[SimpleRunTracker] Cannot pause - not tracking or already paused'
      );
      return;
    }

    this.isPaused = true;
    this.pauseCount++;
    this.durationTracker.pause();

    // Update session state
    await this.saveSessionState();
    this.syncWatchControlNotification();

    console.log('[SimpleRunTracker] Paused');
  }

  /**
   * Resume tracking
   */
  async resumeTracking(): Promise<void> {
    if (!this.isTracking || !this.isPaused) {
      console.warn(
        '[SimpleRunTracker] Cannot resume - not tracking or not paused'
      );
      return;
    }

    this.isPaused = false;
    this.durationTracker.resume();

    // Update session state
    await this.saveSessionState();
    this.syncWatchControlNotification();

    console.log('[SimpleRunTracker] Resumed');
  }

  /**
   * Mark a manual lap (can be triggered from phone TrackerControls or SpellboundOS watch action)
   */
  recordManualLap(): { lapNumber: number; distanceMeters: number; durationSec: number } | null {
    if (!this.isTracking) return null;
    const elapsedSec = this.durationTracker.getDuration();
    const existingSplits = this.splitTracker.getSplits();
    const lapNumber = existingSplits.length + 1;
    const unitSystem = this.splitTracker.getUnitSystem();
    const unitLabel = unitSystem === 'imperial' ? 'mi' : 'km';
    const distUnits =
      unitSystem === 'imperial'
        ? (this.runningDistance / 1609.34).toFixed(2)
        : (this.runningDistance / 1000).toFixed(2);
    const activityConfig = getActivityConfig(this.activityType);
    const avgSpeedKmh =
      this.runningDistance > 0 && elapsedSec > 0
        ? (this.runningDistance / elapsedSec) * 3.6
        : 0;
    const primaryMetricText =
      activityConfig.primaryMetric === 'speed'
        ? `${formatSpeedValue(avgSpeedKmh, unitSystem)} ${unitSystem === 'imperial' ? 'mph' : 'km/h'}`
        : `${formatPaceValue(this.runningDistance > 0 ? (elapsedSec / this.runningDistance) * 1000 : 0, unitSystem)}/${unitLabel}`;

    spellboundNotificationService
      .notifySplitMilestone({
        activityLabel: activityConfig.label,
        splitNumber: lapNumber,
        splitDistanceLabel: `Lap ${lapNumber} (${distUnits} ${unitLabel})`,
        primaryMetricText,
        elevationGainMeters: Math.round(this.runningElevationGain),
      })
      .catch(() => {});

    this.syncWatchControlNotification();
    return {
      lapNumber,
      distanceMeters: this.runningDistance,
      durationSec: elapsedSec,
    };
  }

  /**
   * Sync the interactive non-ongoing SpellboundOS Watch Control Card in-place
   */
  private syncWatchControlNotification(): void {
    if (!this.isTracking) return;
    const activityConfig = getActivityConfig(this.activityType);
    const unitSystem = this.splitTracker.getUnitSystem();
    const duration = this.durationTracker.getDuration();
    const distText =
      unitSystem === 'imperial'
        ? `${((this.runningDistance / 1000) * 0.621371).toFixed(2)} mi`
        : `${(this.runningDistance / 1000).toFixed(2)} km`;
    const hrs = Math.floor(duration / 3600);
    const mins = Math.floor((duration % 3600) / 60);
    const secs = Math.floor(duration % 60);
    const durText =
      hrs > 0
        ? `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
        : `${mins}:${String(secs).padStart(2, '0')}`;
    const avgSpeedKmh =
      this.runningDistance > 0 && duration > 0
        ? (this.runningDistance / duration) * 3.6
        : 0;
    const paceSecPerKm =
      this.runningDistance > 0 && duration > 0
        ? (duration / this.runningDistance) * 1000
        : 0;
    const caloriesKcal = activityMetricsService.estimateCalories(
      this.activityType,
      this.runningDistance,
      duration,
      undefined,
      this.runningElevationGain
    );
    const avgSpeedText = `${formatSpeedValue(avgSpeedKmh, unitSystem)} ${unitSystem === 'imperial' ? 'mph' : 'km/h'}`;
    const primaryMetricText =
      activityConfig.primaryMetric === 'speed'
        ? avgSpeedText
        : `${formatPaceValue(paceSecPerKm, unitSystem)}/${unitSystem === 'imperial' ? 'mi' : 'km'}`;

    // Stream structured live stats directly to the Kratos / RUNSTR SpellboundOS watch app
    spellboundWatchLinkService
      .pushWorkoutStats({
        active: true,
        paused: this.isPaused,
        unitSystem,
        activityType: this.activityType,
        sportName: activityConfig.label,
        durationSec: duration,
        distanceMeters: this.runningDistance,
        avgSpeedKmh,
        currentSpeedKmh: this.currentSpeedKmh,
        caloriesKcal,
        elevationGainMeters: Math.round(this.runningElevationGain),
        paceSecPerKm,
      })
      .catch(() => {});

    spellboundNotificationService
      .syncWatchControlCard({
        activityLabel: activityConfig.label,
        distanceText: distText,
        durationText: durText,
        primaryMetricText,
        avgSpeedText,
        caloriesKcal,
        isPaused: this.isPaused,
        elevationGainMeters: Math.round(this.runningElevationGain),
      })
      .catch(() => {});
  }

  /**
   * Stop tracking and return final session
   * MEMORY-ONLY ARCHITECTURE: Uses incrementally calculated distance, no GPS array persistence
   */
  async stopTracking(): Promise<RunSession | null> {
    if (!this.isTracking) {
      console.warn('[SimpleRunTracker] Not tracking, nothing to stop');
      return null;
    }

    console.log('[SimpleRunTracker] Stopping tracking...');

    // Stop watchdog first
    this.stopWatchdog();

    // Stop WorkoutRecovery checkpointing
    workoutRecovery.stopCheckpointing();

    // Stop periodic metrics save
    this.stopMetricsSave();

    // Purge any unencrypted map tile caches accumulated during tracking
    encryptedVaultService.purgeTransientCaches().catch(() => {});

    // Drain any buffered native AOSP GPS points before stopping
    await this.syncBufferedLocations();

    // Unsubscribe JS listener
    if (this.locationUnsubscribe) {
      this.locationUnsubscribe();
      this.locationUnsubscribe = null;
    }

    // Stop AOSP GPS foreground service
    try {
      if (await aospLocationService.isTracking()) {
        await aospLocationService.stopTracking();
      }
    } catch (error) {
      console.error('[SimpleRunTracker] Error stopping AOSP GPS:', error);
    }

    // Allow device to sleep again (release keep-awake)
    try {
      deactivateKeepAwake('gps-tracking');
      console.log('[SimpleRunTracker] 🔋 Keep-awake deactivated - device can sleep');
    } catch (error) {
      console.warn('[SimpleRunTracker] Keep-awake deactivation failed:', error);
    }

    // Stop duration tracker
    this.durationTracker.stop();

    // MEMORY-ONLY ARCHITECTURE: Use incrementally calculated values
    const distance = this.runningDistance;
    const duration = this.durationTracker.getDuration();
    const elevationGain = Math.round(this.runningElevationGain);
    const elevationLoss = Math.round(this.runningElevationLoss);
    const avgSpeedKmh =
      distance > 0 && duration > 0 ? (distance / duration) * 3.6 : 0;
    const maxSpeedKmh = Math.max(this.maxSpeedKmh, avgSpeedKmh);
    const splits = this.splitTracker.getSplits();
    const completedActivity = getActivityConfig(this.activityType);
    const routePoints = [...this.recordedRoute];
    if (
      this.lastCursor &&
      Number.isFinite(this.lastCursor.lat) &&
      Number.isFinite(this.lastCursor.lon)
    ) {
      const lastPt = routePoints[routePoints.length - 1];
      if (
        !lastPt ||
        vincentyMeters(lastPt.lat, lastPt.lon, this.lastCursor.lat, this.lastCursor.lon) >= 1.5
      ) {
        routePoints.push({
          lat: this.lastCursor.lat,
          lon: this.lastCursor.lon,
          alt:
            this.lastCursor.altitude !== null &&
            this.lastCursor.altitude !== undefined &&
            Number.isFinite(this.lastCursor.altitude)
              ? Math.round(this.lastCursor.altitude * 10) / 10
              : undefined,
          ts: Date.now(),
        });
      }
    }
    const altStats = computeAltitudeStats(routePoints);
    const terrain = inferTerrain(this.activityType, distance, elevationGain);

    const session: RunSession = {
      id: this.sessionId || `kratos_${this.activityType}_${Date.now()}`,
      activityType: this.activityType,
      startTime: this.startTime,
      endTime: Date.now(),
      distance,
      duration,
      pausedDuration: this.durationTracker.getTotalPausedTime(),
      pauseCount: this.pauseCount,
      presetDistance: this.presetDistance || undefined,
      splits: splits.length > 0 ? splits : undefined,
      elevationGain,
      elevationLoss,
      altitudeMin: altStats.minM,
      altitudeMax: altStats.maxM,
      altitudeAvg: altStats.avgM,
      elevationProfile: altStats.profile.length >= 2 ? altStats.profile : undefined,
      terrain,
      routePoints: routePoints.length > 0 ? routePoints : undefined,
      gpsPoints: this.cachedGpsPoints.length > 0 ? [...this.cachedGpsPoints] : undefined,
      currentSpeedKmh: 0,
      avgSpeedKmh: Number(avgSpeedKmh.toFixed(1)),
      maxSpeedKmh: Number(maxSpeedKmh.toFixed(1)),
    };

    // Dismiss active SpellboundOS watch control card & clear live watch app stream
    spellboundWatchLinkService.clearWorkoutStats().catch(() => {});
    spellboundNotificationService.clearWatchControlCard().catch(() => {});

    // Post discrete non-ongoing summary notification for SpellboundFit -> SpellboundOS
    if (distance >= 50 || duration >= 30) {
      const unitSystem = this.splitTracker.getUnitSystem();
      const distText =
        unitSystem === 'imperial'
          ? `${((distance / 1000) * 0.621371).toFixed(2)} mi`
          : `${(distance / 1000).toFixed(2)} km`;
      const hrs = Math.floor(duration / 3600);
      const mins = Math.floor((duration % 3600) / 60);
      const secs = Math.floor(duration % 60);
      const durText =
        hrs > 0
          ? `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
          : `${mins}:${String(secs).padStart(2, '0')}`;
      const primaryMetricText =
        completedActivity.primaryMetric === 'speed'
          ? `${formatSpeedValue(avgSpeedKmh, unitSystem)} ${unitSystem === 'imperial' ? 'mph' : 'km/h'}`
          : `${formatPaceValue(distance > 0 ? (duration / distance) * 1000 : 0, unitSystem)}/${unitSystem === 'imperial' ? 'mi' : 'km'}`;

      spellboundNotificationService
        .notifyWorkoutCompleted({
          activityLabel: completedActivity.label,
          distanceText: distText,
          durationText: durText,
          primaryMetricText,
          elevationGainMeters: elevationGain,
          workoutId: session.id,
        })
        .catch(() => {});
    }

    // Reset ALL state to prevent corruption between sessions
    this.isTracking = false;
    this.isPaused = false;
    this.sessionId = null;
    this.presetDistance = null;
    this.autoStopCallback = null;

    // MEMORY-ONLY ARCHITECTURE: Reset GPS state
    this.cachedGpsPoints = [];
    this.recordedRoute = [];
    this.lastCursor = null;
    this.lastGpsPoint = null;
    this.lastFilteredPoint = null;
    this.runningDistance = 0;
    this.runningElevationGain = 0;
    this.runningElevationLoss = 0;
    this.altitudeWindow = [];
    this.lastSmoothedAltitude = null;
    this.currentSpeedKmh = 0;
    this.maxSpeedKmh = 0;
    this.lastGPSUpdate = Date.now();

    // Reset GPS recovery state
    this.isInGPSRecovery = false;
    this.recoveryPointsSkipped = 0;
    this.gpsFailureCount = 0;
    this.lastGPSError = null;

    // Reset split tracker for next session
    this.splitTracker.reset();

    // Clear session state from AsyncStorage
    await AsyncStorage.removeItem(SESSION_STATE_KEY);
    await AsyncStorage.removeItem(ACTIVE_METRICS_KEY);
    await AsyncStorage.removeItem(LAST_GPS_POINT_KEY);

    // Clear WorkoutRecovery checkpoint (session ended normally)
    await workoutRecovery.clearCheckpoint();

    console.log(
      `[SimpleRunTracker] ✅ Session completed: ${(distance / 1000).toFixed(
        2
      )} km in ${session.duration}s`
    );

    return session;
  }

  /**
   * Get current session data (for live UI updates)
   * MEMORY-ONLY ARCHITECTURE: Uses incrementally calculated distance and elevation
   */
  getRecordedRoute(): RoutePoint[] {
    return this.recordedRoute;
  }

  getCurrentCursor() {
    return this.lastCursor;
  }

  getCurrentSession(): Partial<RunSession> | null {
    if (!this.isTracking) {
      return null;
    }

    const elevationGain = Math.round(this.runningElevationGain);
    const elevationLoss = Math.round(this.runningElevationLoss);
    const duration = this.durationTracker.getDuration();
    const avgSpeedKmh =
      this.runningDistance > 0 && duration > 0
        ? (this.runningDistance / duration) * 3.6
        : 0;
    const splits = this.splitTracker.getSplits();

    return {
      id: this.sessionId || `kratos_${this.activityType}_${Date.now()}`,
      activityType: this.activityType,
      startTime: this.startTime,
      distance: this.runningDistance,
      duration,
      pausedDuration: this.durationTracker.getTotalPausedTime(),
      pauseCount: this.pauseCount,
      gpsPoints: this.cachedGpsPoints.slice(-100),
      presetDistance: this.presetDistance || undefined,
      splits,
      elevationGain,
      elevationLoss,
      currentSpeedKmh: Number(this.currentSpeedKmh.toFixed(1)),
      avgSpeedKmh: Number(avgSpeedKmh.toFixed(1)),
      maxSpeedKmh: Number(this.maxSpeedKmh.toFixed(1)),
    };
  }

  /**
   * Set callback for auto-stop when preset distance is reached
   * @param callback - Function to call when auto-stop is triggered
   */
  setAutoStopCallback(callback: () => void): void {
    this.autoStopCallback = callback;
  }

  /**
   * Check if auto-stop should be triggered (preset distance reached)
   * Can be called from UI update interval for more responsive auto-stopping
   * @returns true if auto-stop was triggered
   */
  checkAutoStop(): boolean {
    if (!this.presetDistance || !this.isTracking) {
      return false;
    }

    // MEMORY-ONLY: Use incrementally calculated distance
    if (this.runningDistance >= this.presetDistance) {
      console.log(
        `[SimpleRunTracker] 🎯 AUTO-STOP: Reached preset distance ${(
          this.presetDistance / 1000
        ).toFixed(2)} km`
      );

      // Trigger callback if set (UI will call stopTracking)
      if (this.autoStopCallback) {
        this.autoStopCallback();
      }

      return true;
    }

    return false;
  }

  /**
   * Append GPS points from background task (REAL-TIME UPDATES!)
   * MEMORY-ONLY ARCHITECTURE: Calculates distance incrementally, no AsyncStorage writes
   *
   * GPS → Background Task → Incremental distance calculation → UI sees fresh data
   * Timer → Pure JS stopwatch → Counts 1, 2, 3, 4, 5...
   */
  appendGpsPointsToCache(points: GPSPoint[]): void {
    if (points.length === 0) {
      // No points received - check for GPS failure
      const now = Date.now();
      const timeSinceLastGPS = now - this.lastGPSUpdate;

      if (timeSinceLastGPS > 10000) {
        this.gpsFailureCount++;
        console.error(
          `🚨 [SimpleRunTracker] GPS FAILURE DETECTED - No updates for ${(
            timeSinceLastGPS / 1000
          ).toFixed(1)}s`
        );

        if (timeSinceLastGPS > 30000 && this.gpsFailureCount > 3) {
          this.lastGPSError = `GPS signal lost for ${Math.floor(
            timeSinceLastGPS / 1000
          )} seconds`;
          CustomAlert.alert(
            'GPS Signal Lost',
            'Distance tracking has stopped. Please ensure you have a clear view of the sky.',
            [{ text: 'OK', style: 'default' }]
          );
        }
      }
      return;
    }

    const now = Date.now();
    const timeSinceLastGPS = now - this.lastGPSUpdate;

    // GPS recovery detection
    if (timeSinceLastGPS > 10000 && !this.isInGPSRecovery) {
      console.log(
        `🔄 [SimpleRunTracker] GPS recovered after ${(
          timeSinceLastGPS / 1000
        ).toFixed(1)}s - entering recovery mode`
      );
      this.isInGPSRecovery = true;
      this.recoveryPointsSkipped = 0;
    }

    // Skip first 2 points after GPS recovery (often inaccurate)
    // Reduced from 3 to 2 to minimize distance loss during walking
    // FIX: Update lastGpsPoint with skipped point's position to preserve continuity.
    // Previously, skipped points did NOT update lastGpsPoint, so after recovery the
    // next accepted point calculated distance from the pre-gap position (potentially
    // minutes ago), causing either phantom distance or lost distance.
    if (this.isInGPSRecovery) {
      if (this.recoveryPointsSkipped < 2) {
        this.recoveryPointsSkipped++;
        console.log(
          `🔄 [SimpleRunTracker] Skipping recovery point ${this.recoveryPointsSkipped}/2`
        );
        // Accept as position baseline WITHOUT adding distance
        // This ensures the next accepted point measures from the correct location
        if (points.length > 0) {
          this.lastGpsPoint = points[points.length - 1];
        }
        this.lastGPSUpdate = now;
        return;
      } else {
        console.log('✅ [SimpleRunTracker] GPS recovery complete');
        this.isInGPSRecovery = false;
        this.gpsFailureCount = 0;
        this.lastGPSError = null;
      }
    }

    // Update GPS health
    this.lastGPSUpdate = now;

    // Assess GPS signal quality using GPSHealthMonitor
    if (points.length > 0 && points[0].accuracy !== undefined) {
      this.lastGPSHealthStatus = gpsHealthMonitor.assessSignalQuality(points[0].accuracy);

      // Log warnings for poor/lost signal
      if (this.lastGPSHealthStatus.message) {
        console.warn(`[GPSHealthMonitor] ${this.lastGPSHealthStatus.message}`);
      }
    }

    // Calculate incremental WGS-84 Vincenty distance, speed, and append to recorded 2D route
    const activityConfig = getActivityConfig(this.activityType);
    const MAX_ROUTE_POINTS = 12000;
    for (const point of points) {
      if (this.lastGpsPoint) {
        const increment = vincentyMeters(
          this.lastGpsPoint.latitude,
          this.lastGpsPoint.longitude,
          point.latitude,
          point.longitude
        );
        const dtSec = (point.timestamp - this.lastGpsPoint.timestamp) / 1000;

        if (increment >= activityConfig.gps.minDistance) {
          this.runningDistance += increment;
        }

        // Update live & max speed (prefer GNSS Doppler speed when available)
        const rawSpeedMs =
          point.speed !== undefined && point.speed >= 0
            ? point.speed
            : dtSec > 0.5
            ? increment / dtSec
            : 0;
        if (rawSpeedMs >= 0 && rawSpeedMs <= activityConfig.gps.maxSpeed) {
          const sampleKmh = rawSpeedMs * 3.6;
          this.currentSpeedKmh =
            this.currentSpeedKmh === 0
              ? sampleKmh
              : this.currentSpeedKmh * 0.65 + sampleKmh * 0.35;
          if (sampleKmh > this.maxSpeedKmh && sampleKmh < activityConfig.gps.maxSpeed * 3.6) {
            this.maxSpeedKmh = sampleKmh;
          }
        }
      }

      // Append to full recorded 2D route (decimate stationary jitter < 2.5m within 5s)
      const prevRoutePt = this.recordedRoute[this.recordedRoute.length - 1];
      const shouldAppendRoute =
        !prevRoutePt ||
        vincentyMeters(prevRoutePt.lat, prevRoutePt.lon, point.latitude, point.longitude) >= 2.5 ||
        point.timestamp - prevRoutePt.ts >= 5000;
      if (shouldAppendRoute) {
        if (this.recordedRoute.length >= MAX_ROUTE_POINTS) {
          this.recordedRoute = this.recordedRoute.filter((_, idx) => idx % 2 === 0);
        }
        this.recordedRoute.push({
          lat: point.latitude,
          lon: point.longitude,
          alt:
            point.altitude !== undefined && Number.isFinite(point.altitude)
              ? Math.round(point.altitude * 10) / 10
              : undefined,
          ts: point.timestamp,
          spd:
            point.speed !== undefined && point.speed >= 0
              ? Math.round(point.speed * 100) / 100
              : undefined,
          acc: point.accuracy !== undefined ? Math.round(point.accuracy) : undefined,
        });
      }

      this.lastGpsPoint = point;
    }

    // MEMORY-ONLY ARCHITECTURE: Smoothed elevation gain (D+) & loss (D-) with hysteresis
    // 5-sample moving average + 3m deadband suppresses raw GPS altitude oscillation
    // essential for trail running, hiking, cycling, and ski touring.
    const ALT_WINDOW_SIZE = 5;
    const ALT_HYSTERESIS_M = 3.0;
    for (const point of points) {
      if (point.altitude !== undefined && point.altitude !== null && Number.isFinite(point.altitude)) {
        this.altitudeWindow.push(point.altitude);
        if (this.altitudeWindow.length > ALT_WINDOW_SIZE) {
          this.altitudeWindow.shift();
        }
        const smoothedAlt =
          this.altitudeWindow.reduce((sum, v) => sum + v, 0) /
          this.altitudeWindow.length;

        if (this.lastSmoothedAltitude === null) {
          this.lastSmoothedAltitude = smoothedAlt;
        } else {
          const delta = smoothedAlt - this.lastSmoothedAltitude;
          if (delta >= ALT_HYSTERESIS_M) {
            this.runningElevationGain += delta;
            this.lastSmoothedAltitude = smoothedAlt;
          } else if (delta <= -ALT_HYSTERESIS_M) {
            this.runningElevationLoss += Math.abs(delta);
            this.lastSmoothedAltitude = smoothedAlt;
          }
        }
      }
    }

    // Keep only last 100 points for route display (not full history)
    const MAX_CACHED_POINTS = 100;
    const newLength = this.cachedGpsPoints.length + points.length;

    if (newLength <= MAX_CACHED_POINTS) {
      this.cachedGpsPoints.push(...points);
    } else if (points.length >= MAX_CACHED_POINTS) {
      this.cachedGpsPoints = points.slice(-MAX_CACHED_POINTS);
    } else {
      const keepFromOld = MAX_CACHED_POINTS - points.length;
      this.cachedGpsPoints = [
        ...this.cachedGpsPoints.slice(-keepFromOld),
        ...points,
      ];
    }

    // Update split tracker for ALL movement sports (1km foot/snow, 5km bike)
    const currentDuration = this.durationTracker.getDuration();
    const pausedDuration = this.durationTracker.getTotalPausedTime() * 1000;

    const newSplit = this.splitTracker.update(
      this.runningDistance,
      currentDuration,
      pausedDuration
    );

    if (newSplit) {
      const unitSystem = this.splitTracker.getUnitSystem();
      const unitLabel = unitSystem === 'imperial' ? 'mi' : 'km';
      const intervalUnits = Number(
        (
          this.splitTracker.getSplitIntervalMeters() /
          (unitSystem === 'imperial' ? 1609 : 1000)
        ).toFixed(1)
      );
      const splitSpeedKmh =
        newSplit.pace > 0 ? 3600 / newSplit.pace : 0;
      const primaryMetricText =
        activityConfig.primaryMetric === 'speed'
          ? `${formatSpeedValue(splitSpeedKmh, unitSystem)} ${unitSystem === 'imperial' ? 'mph' : 'km/h'}`
          : `${formatPaceValue(newSplit.pace, unitSystem)}/${unitLabel}`;

      // Mirror discrete non-ongoing split alert to SpellboundFit -> SpellboundOS
      spellboundNotificationService
        .notifySplitMilestone({
          activityLabel: activityConfig.label,
          splitNumber: newSplit.number,
          splitDistanceLabel: `${(newSplit.number * intervalUnits).toFixed(0)} ${unitLabel}`,
          primaryMetricText,
          elevationGainMeters: Math.round(this.runningElevationGain),
        })
        .catch(() => {});
      this.syncWatchControlNotification();

      TTSAnnouncementService.announceSplit(newSplit).catch((err) => {
        console.error('[SimpleRunTracker] Failed to announce split:', err);
      });
    }

    // Throttled update of local ongoing foreground notification (silent; ignored by watch)
    if (now - this.lastNotificationUpdateMs >= 10000) {
      this.lastNotificationUpdateMs = now;
      const distKm = (this.runningDistance / 1000).toFixed(2);
      const elevStr =
        this.runningElevationGain >= 5
          ? ` • +${Math.round(this.runningElevationGain)}m`
          : '';
      aospLocationService
        .updateNotification(
          `Kratos — ${activityConfig.label}`,
          `${distKm} km${elevStr}`
        )
        .catch(() => {});
    }

    // Check for auto-stop (preset distance reached)
    this.checkAutoStop();

    console.log(
      `[SimpleRunTracker] 📍 Distance: ${(this.runningDistance / 1000).toFixed(
        2
      )} km (+${points.length} points)`
    );
  }

  /**
   * Start periodic metrics save for crash recovery
   * Saves distance, duration, splits every 30 seconds (tiny writes, not GPS arrays)
   */
  private startMetricsSave(): void {
    if (this.metricsSaveInterval) {
      clearInterval(this.metricsSaveInterval);
    }

    this.metricsSaveInterval = setInterval(() => {
      if (this.isTracking && !this.isPaused) {
        // CRITICAL FIX: Wrap async call with error handling to prevent unhandled promise rejections
        // Unhandled rejections can terminate iOS apps during long workouts
        this.saveActiveMetrics().catch((error) => {
          console.error('[SimpleRunTracker] Metrics save failed (non-fatal):', error);
        });
      }
    }, this.METRICS_SAVE_INTERVAL_MS);

    console.log('[SimpleRunTracker] Started periodic metrics save (every 30s)');
  }

  /**
   * Stop periodic metrics save
   */
  private stopMetricsSave(): void {
    if (this.metricsSaveInterval) {
      clearInterval(this.metricsSaveInterval);
      this.metricsSaveInterval = null;
    }
    console.log('[SimpleRunTracker] Stopped periodic metrics save');
  }

  /**
   * Save current metrics to AsyncStorage for crash recovery
   * Only saves aggregate metrics (tiny payload), NOT GPS coordinates
   */
  private async saveActiveMetrics(): Promise<void> {
    try {
      const metrics = {
        distance: this.runningDistance,
        elevationGain: this.runningElevationGain,
        elevationLoss: this.runningElevationLoss,
        maxSpeedKmh: this.maxSpeedKmh,
        duration: this.durationTracker.getDuration(),
        splits: this.splitTracker.getSplits(),
        pauseCount: this.pauseCount,
        timestamp: Date.now(),
      };

      await AsyncStorage.setItem(ACTIVE_METRICS_KEY, JSON.stringify(metrics));
      console.log(
        `[SimpleRunTracker] 💾 Metrics saved: ${(this.runningDistance / 1000).toFixed(2)} km`
      );
    } catch (error) {
      console.error('[SimpleRunTracker] Error saving metrics:', error);
    }
  }

  /**
   * Calculate total distance from GPS points using Haversine formula
   */
  private calculateTotalDistance(points: GPSPoint[]): number {
    if (points.length < 2) {
      return 0;
    }

    let totalDistance = 0;
    for (let i = 1; i < points.length; i++) {
      totalDistance += this.haversineDistance(points[i - 1], points[i]);
    }

    return totalDistance;
  }

  /**
   * Haversine formula for distance between two GPS points
   */
  private haversineDistance(p1: GPSPoint, p2: GPSPoint): number {
    const R = 6371000; // Earth's radius in meters
    const φ1 = (p1.latitude * Math.PI) / 180;
    const φ2 = (p2.latitude * Math.PI) / 180;
    const Δφ = ((p2.latitude - p1.latitude) * Math.PI) / 180;
    const Δλ = ((p2.longitude - p1.longitude) * Math.PI) / 180;

    const a =
      Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
      Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c; // Distance in meters
  }

  /**
   * Calculate total elevation gain from GPS points
   * Only counts positive changes > 2m to filter altimeter noise
   */
  private calculateElevationGain(points: GPSPoint[]): number {
    if (points.length < 2) return 0;

    let totalGain = 0;
    let lastAltitude: number | null = null;

    for (const point of points) {
      if (point.altitude === undefined || point.altitude === null) continue;

      if (lastAltitude !== null) {
        const delta = point.altitude - lastAltitude;
        // Only count gains > 2m to filter GPS altitude noise
        if (delta > 2) {
          totalGain += delta;
        }
      }
      lastAltitude = point.altitude;
    }

    return Math.round(totalGain);
  }

  /**
   * Save session state to AsyncStorage (includes complete tracker state)
   * Duration is calculated on-demand, no need to persist it
   */
  private async saveSessionState() {
    try {
      const trackerState = this.durationTracker.exportState();
      const state: SessionState = {
        sessionId: this.sessionId || '',
        activityType: this.activityType,
        isTracking: this.isTracking,
        isPaused: this.isPaused,
        startTime: this.startTime,
        pauseCount: this.pauseCount,
        presetDistance: this.presetDistance || undefined,
        // Include tracker state for session recovery
        trackerStartTime: trackerState.startTime,
        trackerTotalPausedTime: trackerState.totalPausedTime,
        trackerPauseStartTime: trackerState.pauseStartTime,
        // Reset GPS warm-up counter for new sessions
        // This is read by SimpleRunTrackerTask to skip first 3 GPS points
        gpsPointCount: 0,
      };
      await AsyncStorage.setItem(SESSION_STATE_KEY, JSON.stringify(state));
      console.log('[SimpleRunTracker] Session state saved');
    } catch (error) {
      console.error('[SimpleRunTracker] Error saving session state:', error);
    }
  }

  /**
   * Get tracking state
   */
  getTrackingState(): 'idle' | 'tracking' | 'paused' {
    if (!this.isTracking) return 'idle';
    return this.isPaused ? 'paused' : 'tracking';
  }

  /**
   * Check if tracking
   */
  isCurrentlyTracking(): boolean {
    return this.isTracking;
  }

  /**
   * Check if paused
   */
  isCurrentlyPaused(): boolean {
    return this.isPaused;
  }

  /**
   * Get GPS health status for UI display
   * Includes data from GPSHealthMonitor for comprehensive signal quality assessment
   */
  getGPSStatus(): {
    isHealthy: boolean;
    lastUpdateSeconds: number;
    errorMessage: string | null;
    isInRecovery: boolean;
    signalQuality: 'excellent' | 'good' | 'poor' | 'lost' | 'unknown';
    accuracy: number | null;
  } {
    const now = Date.now();
    const timeSinceLastGPS = (now - this.lastGPSUpdate) / 1000;

    // Use GPSHealthMonitor data if available
    const signalQuality = this.lastGPSHealthStatus?.quality ?? 'unknown';
    const accuracy = this.lastGPSHealthStatus?.accuracy ?? null;
    const healthMonitorMessage = this.lastGPSHealthStatus?.message ?? null;

    return {
      isHealthy: timeSinceLastGPS < 10 && !this.isInGPSRecovery && signalQuality !== 'lost',
      lastUpdateSeconds: Math.floor(timeSinceLastGPS),
      errorMessage: this.lastGPSError || healthMonitorMessage,
      isInRecovery: this.isInGPSRecovery,
      signalQuality,
      accuracy,
    };
  }

  /**
   * Start GPS watchdog - detects and recovers from silent GPS failures
   * Runs in foreground, reads timestamp written by background task
   */
  private startWatchdog(): void {
    if (this.watchdogInterval) {
      clearInterval(this.watchdogInterval);
    }
    this.gpsRestartAttempts = 0;

    this.watchdogInterval = setInterval(async () => {
      // CRITICAL FIX: Wrap entire watchdog logic in try-catch to prevent crashes
      // Also re-check isTracking after async operations to handle race conditions
      try {
        // Track watchdog activity for debug UI
        this.debugState.watchdogLastCheck = Date.now();

        if (!this.isTracking || this.isPaused) return;

        // Read last GPS time from AsyncStorage (shared with background task)
        try {
          const lastTimeStr = await AsyncStorage.getItem('@runstr:last_gps_time');
          // Re-check tracking state after async operation (may have stopped during await)
          if (!this.isTracking) return;

          if (lastTimeStr) {
            this.lastGPSUpdate = parseInt(lastTimeStr, 10);
          }
        } catch (e) {
          console.warn('[WATCHDOG] Failed to read last GPS time:', e);
          return; // Exit gracefully on storage error
        }

        // Re-check tracking state before attempting recovery
        if (!this.isTracking || this.isPaused) return;

        const gap = Date.now() - this.lastGPSUpdate;

        if (gap > this.GPS_TIMEOUT_MS) {
          console.warn(
            `[WATCHDOG] GPS silent for ${(gap / 1000).toFixed(0)}s - attempting recovery`
          );
          await this.attemptGPSRecovery();
        }
      } catch (error) {
        // CRITICAL: Catch any errors to prevent watchdog from crashing the app
        console.error('[WATCHDOG] Unexpected error (non-fatal):', error);
      }
    }, this.WATCHDOG_CHECK_MS);

    console.log('[WATCHDOG] Started - monitoring GPS health every 5s');
  }

  /**
   * Stop GPS watchdog
   */
  private stopWatchdog(): void {
    if (this.watchdogInterval) {
      clearInterval(this.watchdogInterval);
      this.watchdogInterval = null;
    }
    console.log('[WATCHDOG] Stopped');
  }

  /**
   * Restart GPS location task WITHOUT clearing AsyncStorage state.
   * Used by watchdog recovery, session restore, and crash auto-recovery.
   * Unlike initializeGPS(), this preserves:
   * - LAST_GPS_POINT_KEY (Stage 1 filter reference for the background task)
   * - SESSION_STATE_KEY (so background task knows session is still active)
   * - ACTIVE_METRICS_KEY (crash recovery metrics)
   */
  private async restartGPSOnly(activityType: string): Promise<void> {
    const activity = getActivityConfig(activityType);
    if (await aospLocationService.isTracking()) {
      await aospLocationService.stopTracking();
    }

    await new Promise((resolve) => setTimeout(resolve, 400));

    this.attachNativeLocationListener();
    await aospLocationService.startTracking({
      timeInterval: activity.gps.timeIntervalMs,
      distanceInterval: activity.gps.distanceIntervalM,
      notificationTitle: `Kratos — ${activity.label}`,
      notificationBody: 'Tracking via AOSP GPS...',
    });

    console.log('[SimpleRunTracker] ✅ AOSP GPS restarted (state preserved)');
  }

  /**
   * Attempt to recover GPS by restarting the location task
   */
  private async attemptGPSRecovery(): Promise<void> {
    if (this.gpsRestartAttempts >= this.MAX_GPS_RESTARTS) {
      console.error(
        `[WATCHDOG] Max restart attempts (${this.MAX_GPS_RESTARTS}) reached - GPS may be unavailable`
      );
      this.lastGPSError =
        'GPS repeatedly failed to restart. Please check your location settings.';
      return;
    }

    this.gpsRestartAttempts++;
    console.log(
      `[WATCHDOG] GPS recovery attempt ${this.gpsRestartAttempts}/${this.MAX_GPS_RESTARTS}`
    );

    try {
      // Restart GPS WITHOUT clearing AsyncStorage keys
      // initializeGPS() was designed for fresh starts and clears LAST_GPS_POINT_KEY,
      // SESSION_STATE_KEY, and ACTIVE_METRICS_KEY. During mid-workout recovery this
      // causes distance loss (Stage 1 filter loses reference) and a race condition
      // (background task sees no session and drops GPS points).
      await this.restartGPSOnly(this.activityType);

      // Update last GPS time to prevent immediate re-trigger
      this.lastGPSUpdate = Date.now();
      await AsyncStorage.setItem(
        '@runstr:last_gps_time',
        this.lastGPSUpdate.toString()
      );

      // Track recovery success for debug UI
      this.debugState.recoverySuccesses++;
      this.debugState.lastRecoveryError = null;
      console.log('[WATCHDOG] GPS recovery successful');
    } catch (error) {
      // Track recovery failure for debug UI
      this.debugState.recoveryFailures++;
      this.debugState.lastRecoveryError = String(error);
      console.error('[WATCHDOG] GPS recovery failed:', error);
    }
  }

  /**
   * Reset GPS restart counter - called when GPS successfully receives a point
   * This allows unlimited recovery from intermittent failures (e.g., Samsung battery management)
   * while still eventually giving up if GPS is truly broken (permissions revoked, hardware failure)
   */
  public resetGPSRestartCounter(): void {
    if (this.gpsRestartAttempts > 0) {
      console.log(
        `[WATCHDOG] GPS working - resetting restart counter (was ${this.gpsRestartAttempts})`
      );
      this.gpsRestartAttempts = 0;
    }
  }

  /**
   * Check for active session and restore if found
   * MEMORY-ONLY ARCHITECTURE: Restores metrics only, GPS tracking restarts fresh
   */
  async restoreSession(): Promise<boolean> {
    // CRITICAL FIX: Don't overwrite an active session with stale stored data
    // This prevents the bug where navigating away and back resets distance
    if (this.isTracking && this.runningDistance > 0) {
      console.log(
        `[SimpleRunTracker] ✅ Active session with ${(this.runningDistance / 1000).toFixed(2)} km - skipping restore to prevent data loss`
      );
      return true; // Already have a valid active session
    }

    try {
      const sessionStateStr = await AsyncStorage.getItem(SESSION_STATE_KEY);
      if (!sessionStateStr) {
        console.log('[SimpleRunTracker] No active session to restore');
        return false;
      }

      const sessionState: SessionState = JSON.parse(sessionStateStr);

      // Restore session data
      this.sessionId = sessionState.sessionId;
      this.activityType =
        normalizeMovementActivityType(sessionState.activityType) ?? 'running';
      this.isTracking = sessionState.isTracking;
      this.isPaused = sessionState.isPaused;
      this.startTime = sessionState.startTime;
      this.pauseCount = sessionState.pauseCount;
      this.presetDistance = sessionState.presetDistance || null;

      // Restore duration tracker state
      this.durationTracker.restoreState({
        startTime: sessionState.trackerStartTime,
        totalPausedTime: sessionState.trackerTotalPausedTime,
        pauseStartTime: sessionState.trackerPauseStartTime,
      });

      // MEMORY-ONLY ARCHITECTURE: Restore metrics (distance, elevation, splits) from periodic save
      try {
        const metricsStr = await AsyncStorage.getItem(ACTIVE_METRICS_KEY);
        if (metricsStr) {
          const metrics = JSON.parse(metricsStr);
          this.runningDistance = metrics.distance || 0;
          this.runningElevationGain = metrics.elevationGain || 0;
          this.runningElevationLoss = metrics.elevationLoss || 0;
          this.maxSpeedKmh = metrics.maxSpeedKmh || 0;
          this.pauseCount = metrics.pauseCount || this.pauseCount;

          if (metrics.splits) {
            this.splitTracker.restoreSplits(metrics.splits);
          }
        }
      } catch (metricsError) {
        console.warn('[SimpleRunTracker] Could not restore metrics:', metricsError);
      }

      this.cachedGpsPoints = [];
      this.lastGpsPoint = null;
      this.lastFilteredPoint = null;
      this.altitudeWindow = [];
      this.lastSmoothedAltitude = null;

      // Restart or reattach AOSP GPS tracking if session was active
      if (this.isTracking && !this.isPaused) {
        const isNativeRunning = await aospLocationService.isTracking();
        if (!isNativeRunning) {
          await this.restartGPSOnly(this.activityType);
        } else {
          this.attachNativeLocationListener();
          await this.syncBufferedLocations();
        }

        // Update last GPS update time to prevent immediate failure detection
        this.lastGPSUpdate = Date.now();

        // Start watchdog for restored session
        this.startWatchdog();

        // Start periodic metrics save
        this.startMetricsSave();
      }

      console.log(
        `[SimpleRunTracker] ✅ Session restored: ${sessionState.sessionId}`
      );
      if (this.presetDistance) {
        console.log(
          `[SimpleRunTracker] 🎯 Restored preset distance: ${(
            this.presetDistance / 1000
          ).toFixed(2)} km`
        );
      }
      return true;
    } catch (error) {
      console.error('[SimpleRunTracker] Error restoring session:', error);
      return false;
    }
  }

  // ============================================================
  // AUTO-RECOVERY - Silent workout resume after app interruption
  // ============================================================

  /**
   * Check for and automatically recover interrupted workouts
   * Called on tracker screen mount - silently resumes if valid checkpoint found
   *
   * Recovery criteria (all must be true):
   * - Checkpoint exists
   * - Checkpoint < 5 minutes old
   * - Checkpoint distance > 10 meters (real workout, not accidental start)
   * - Checkpoint duration > 60 seconds
   *
   * @returns Object with recovered flag and optional checkpoint data for UI sync
   */
  async checkAndAutoRecover(): Promise<{
    recovered: boolean;
    checkpoint?: {
      distance: number;
      duration: number;
      pausedDuration: number;
      activityType: MovementActivityType;
    };
  }> {
    // Don't recover if already tracking
    if (this.isTracking) {
      console.log('[SimpleRunTracker] Already tracking, skipping auto-recovery');
      return { recovered: false };
    }

    try {
      const checkpoint = await workoutRecovery.checkForRecoverableWorkout();

      if (!checkpoint) {
        console.log('[SimpleRunTracker] No checkpoint found for auto-recovery');
        return { recovered: false };
      }

      // Check if checkpoint is recent enough (< 15 minutes old)
      // Extended from 5 min to 15 min to align with WorkoutRecovery's 1-hour window
      // and give users more time to recover crashed workouts
      const AUTO_RECOVERY_MAX_AGE_MS = 15 * 60 * 1000; // 15 minutes
      const age = Date.now() - checkpoint.timestamp;

      if (age > AUTO_RECOVERY_MAX_AGE_MS) {
        console.log(
          `[SimpleRunTracker] Checkpoint too old for auto-recovery (${Math.round(
            age / 1000
          )}s > 300s), discarding`
        );
        await workoutRecovery.clearCheckpoint();
        return { recovered: false };
      }

      // Additional validation: must have meaningful workout data
      if (checkpoint.distance < 10 || checkpoint.duration < 60) {
        console.log(
          `[SimpleRunTracker] Checkpoint too short for auto-recovery (${checkpoint.distance}m, ${checkpoint.duration}s)`
        );
        await workoutRecovery.clearCheckpoint();
        return { recovered: false };
      }

      // Auto-restore the session
      console.log(
        `[SimpleRunTracker] 🔄 AUTO-RECOVERING interrupted workout: ${(
          checkpoint.distance / 1000
        ).toFixed(2)} km, ${checkpoint.duration}s`
      );

      // Restore state from checkpoint
      this.sessionId = checkpoint.sessionId;
      this.activityType = checkpoint.activityType;
      this.startTime = checkpoint.startTime;
      this.runningDistance = checkpoint.distance;
      this.cachedGpsPoints = checkpoint.gpsPoints || [];
      this.isTracking = true;
      this.isPaused = false;

      // Set last GPS point from cached points for incremental distance
      if (this.cachedGpsPoints.length > 0) {
        this.lastGpsPoint = this.cachedGpsPoints[this.cachedGpsPoints.length - 1];
      }

      // Restore duration tracker state
      // Calculate total paused time including time since checkpoint was saved
      const pausedDurationMs = checkpoint.pausedDuration * 1000;
      const timeSinceCheckpoint = Date.now() - checkpoint.timestamp;
      this.durationTracker.restoreState({
        startTime: checkpoint.startTime,
        totalPausedTime: pausedDurationMs + timeSinceCheckpoint,
        pauseStartTime: 0, // Not paused
      });

      // Reset GPS state for fresh tracking
      this.lastGPSUpdate = Date.now();
      this.isInGPSRecovery = false;
      this.recoveryPointsSkipped = 0;
      this.gpsFailureCount = 0;
      this.lastGPSError = null;

      // Reset debug state
      this.resetDebugState();

      // Reset GPS health monitor
      gpsHealthMonitor.reset();
      this.lastGPSHealthStatus = null;

      // Restore split tracking for any movement activity
      const activityConfig = getActivityConfig(this.activityType);
      let unitSystem: UnitSystem = 'metric';
      try {
        const stored = await AsyncStorage.getItem(UNIT_PREFERENCE_KEY);
        if (stored === 'imperial' || stored === 'metric') {
          unitSystem = stored;
        }
      } catch {
        // Default to metric
      }
      this.splitTracker.start(
        checkpoint.startTime,
        unitSystem,
        activityConfig.splitIntervalMeters
      );
      this.splitTracker.update(
        checkpoint.distance,
        checkpoint.duration,
        checkpoint.pausedDuration * 1000
      );

      // Start GPS tracking (use restartGPSOnly to preserve AsyncStorage state)
      await this.restartGPSOnly(this.activityType);

      // Re-acquire Android wake lock — without this, Doze Mode can kill GPS within minutes
      try {
        await activateKeepAwakeAsync('gps-tracking');
      } catch (error) {
        console.warn('[SimpleRunTracker] Keep-awake re-activation failed after recovery:', error);
      }

      // Start watchdog
      this.startWatchdog();

      // Start periodic metrics save
      this.startMetricsSave();

      // Start WorkoutRecovery checkpointing (continues saving)
      workoutRecovery.startCheckpointing(
        this.sessionId!,
        this.activityType,
        this.startTime,
        () => ({
          distance: this.runningDistance,
          duration: this.durationTracker.getDuration(),
          pausedDuration: this.durationTracker.getTotalPausedTime(),
          gpsPoints: this.cachedGpsPoints,
        })
      );

      // Clear the old checkpoint (we've restored it)
      await workoutRecovery.clearCheckpoint();

      console.log(
        `[SimpleRunTracker] ✅ AUTO-RECOVERY COMPLETE: Workout resumed`
      );

      return {
        recovered: true,
        checkpoint: {
          distance: checkpoint.distance,
          duration: checkpoint.duration,
          pausedDuration: checkpoint.pausedDuration,
          activityType: checkpoint.activityType,
        },
      };
    } catch (error) {
      console.error('[SimpleRunTracker] Error during auto-recovery:', error);
      // Clear potentially corrupted checkpoint
      try {
        await workoutRecovery.clearCheckpoint();
      } catch (e) {
        // Ignore cleanup errors
      }
      return { recovered: false };
    }
  }

  // ============================================================
  // DEBUG METHODS - For diagnostic UI (GPS death diagnosis)
  // ============================================================

  /**
   * Get comprehensive debug state for diagnostic overlay
   * Async because it checks Location subscription status
   */
  async getDebugState(): Promise<{
    isTracking: boolean;
    isPaused: boolean;
    watchdogActive: boolean;
    watchdogLastCheck: number;
    msSinceWatchdogCheck: number;
    subscriptionReportsActive: boolean;
    taskManagerHeartbeat: number;
    msSinceTaskHeartbeat: number;
    gpsRestartAttempts: number;
    recoverySuccesses: number;
    recoveryFailures: number;
    lastRecoveryError: string | null;
    runningDistance: number;
    totalPointsReceived: number;
    lastPointAccuracy: number;
    cachedPointsCount: number;
    lastGPSError: string | null;
  }> {
    // Check AOSP GPS foreground service status
    let subscriptionActive = false;
    try {
      subscriptionActive = await aospLocationService.isTracking();
    } catch {
      // Ignore
    }

    // Read TaskManager heartbeat from AsyncStorage
    let taskHeartbeat = 0;
    try {
      const ts = await AsyncStorage.getItem('@runstr:last_gps_time');
      taskHeartbeat = ts ? parseInt(ts, 10) : 0;
    } catch (e) {
      // Ignore - heartbeat read failed
    }

    return {
      // Core Status
      isTracking: this.isTracking,
      isPaused: this.isPaused,

      // Watchdog Health
      watchdogActive: this.watchdogInterval !== null,
      watchdogLastCheck: this.debugState.watchdogLastCheck,
      msSinceWatchdogCheck: Date.now() - this.debugState.watchdogLastCheck,

      // GPS Subscription
      subscriptionReportsActive: subscriptionActive,
      taskManagerHeartbeat: taskHeartbeat,
      msSinceTaskHeartbeat: taskHeartbeat > 0 ? Date.now() - taskHeartbeat : 0,

      // Recovery Stats
      gpsRestartAttempts: this.gpsRestartAttempts,
      recoverySuccesses: this.debugState.recoverySuccesses,
      recoveryFailures: this.debugState.recoveryFailures,
      lastRecoveryError: this.debugState.lastRecoveryError,

      // Distance Tracking
      runningDistance: this.runningDistance,
      totalPointsReceived: this.debugState.totalPointsReceived,
      lastPointAccuracy: this.debugState.lastPointAccuracy,
      cachedPointsCount: this.cachedGpsPoints.length,

      // Error State
      lastGPSError: this.lastGPSError,
    };
  }

  /**
   * Increment points received counter (called from background task)
   */
  incrementPointsReceived(count: number, accuracy?: number): void {
    this.debugState.totalPointsReceived += count;
    if (accuracy !== undefined) {
      this.debugState.lastPointAccuracy = accuracy;
    }
  }

  /**
   * Reset debug state for new session
   */
  private resetDebugState(): void {
    this.debugState = {
      watchdogLastCheck: 0,
      recoverySuccesses: 0,
      recoveryFailures: 0,
      lastRecoveryError: null,
      totalPointsReceived: 0,
      lastPointAccuracy: 0,
    };
  }
}

// Export singleton instance
export const simpleRunTracker = SimpleRunTracker.getInstance();
