/**
 * RunningTrackerScreen - Kratos Multi-Sport AOSP GPS Tracker + Live 2D Route Map
 *
 * UX Flow:
 * 1. Idle: Roadstr-style cold-start GNSS warm-up locks satellites immediately and displays
 *    live GPS readiness (`Acquiring GNSS` -> `GPS Locked ±Xm`) + optional 2D map preview.
 * 2. Active: Live pure-2D road/trail map with directional arrow cursor, glowing violet
 *    route polyline, live distance/time/pace/speed/elevation HUD, and two-way SpellboundOS
 *    watch controls (`Pause/Resume/Lap/Stop/Note`).
 * 3. Summary: Full recorded route encrypted locally via AndroidKeyStore AES-256-GCM,
 *    rendered with 2D map, elevation profile, altitude, terrain, calories & privacy toggle.
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Platform,
  ScrollView,
  TouchableOpacity,
  InteractionManager,
  AppState,
} from 'react-native';
import { encryptedVaultService } from '../../services/native/EncryptedVaultService';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import Toast from 'react-native-toast-message';
import { theme } from '../../styles/theme';
import {
  MOVEMENT_ACTIVITY_LIST,
  getActivityConfig,
  normalizeMovementActivityType,
  type MovementActivityType,
} from '../../config/activities';
import { CustomAlert } from '../../components/ui/CustomAlert';
import { simpleRunTracker } from '../../services/activity/SimpleRunTracker';
import { useStartCountdown } from '../../hooks/useStartCountdown';
import type { RunSession } from '../../services/activity/SimpleRunTracker';
import type { Split } from '../../services/activity/SplitTrackingService';
import { activityMetricsService } from '../../services/activity/ActivityMetricsService';
import { BatteryWarning } from '../../components/activity/BatteryWarning';
import { WorkoutSummaryModal } from '../../components/activity/WorkoutSummaryModal';
import LocalWorkoutStorageService from '../../services/fitness/LocalWorkoutStorageService';
import { HoldToStartButton } from '../../components/activity/HoldToStartButton';
import { TrackerControls } from '../../components/activity/TrackerControls';
import { useLiveRunMetrics, formatElapsedTime } from './useLiveRunMetrics';
import { useActiveRunGuard } from './useActiveRunGuard';
import { HeroMetric } from '../../components/activity/HeroMetric';
import {
  SecondaryMetricRow,
  type SecondaryMetric,
} from '../../components/activity/SecondaryMetricRow';
import { SplitsBar } from '../../components/activity/SplitsBar';
import { CountdownOverlay } from '../../components/activity/CountdownOverlay';
import { Kratos2DMap, type CursorPosition } from '../../components/map/Kratos2DMap';
import { spellboundNotificationService } from '../../services/native/SpellboundNotificationService';
import {
  aospLocationService,
  type GpsWarmupSnapshot,
} from '../../services/native/AospLocationService';
import {
  inferTerrain,
  type RoutePoint,
  type TerrainType,
} from '../../utils/routeGeometry';

const MIN_WORKOUT_DISTANCE_METERS = 10;
const SELECTED_ACTIVITY_KEY = '@kratos:selected_activity';

interface RunningTrackerScreenProps {
  onWorkoutStateChange?: (isActive: boolean) => void;
}

export const RunningTrackerScreen: React.FC<RunningTrackerScreenProps> = ({
  onWorkoutStateChange,
}) => {
  const navigation = useNavigation<any>();
  const [selectedActivity, setSelectedActivity] = useState<MovementActivityType>('running');
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const [isTracking, setIsTracking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [watchNote, setWatchNote] = useState<string | null>(null);
  const [showIdleMapPreview, setShowIdleMapPreview] = useState(false);
  const [isMapDragging, setIsMapDragging] = useState(false);
  const [gpsWarmup, setGpsWarmup] = useState<GpsWarmupSnapshot>({
    phase: 'acquiring',
    cached: false,
    satellitesInView: 0,
    satellitesUsed: 0,
    location: null,
  });
  const [liveRoute, setLiveRoute] = useState<RoutePoint[]>([]);
  const [liveCursor, setLiveCursor] = useState<CursorPosition | null>(null);
  const [summaryModalVisible, setSummaryModalVisible] = useState(false);
  const { countdown, start: startCountdown } = useStartCountdown(() =>
    proceedWithTracking()
  );
  const [workoutData, setWorkoutData] = useState<{
    type: MovementActivityType;
    distance: number;
    duration: number;
    calories: number;
    elevation?: number;
    elevationLoss?: number;
    altitudeMin?: number;
    altitudeMax?: number;
    altitudeAvg?: number;
    elevationProfile?: number[];
    terrain?: TerrainType;
    routePoints?: RoutePoint[];
    pace?: number;
    speed?: number;
    maxSpeed?: number;
    splits?: Split[];
    localWorkoutId?: string;
  } | null>(null);
  const [alertVisible, setAlertVisible] = useState(false);
  const [alertConfig, setAlertConfig] = useState<{
    title: string;
    message: string;
    buttons: Array<{
      text: string;
      onPress?: () => void;
      style?: 'default' | 'cancel' | 'destructive';
    }>;
  }>({
    title: '',
    message: '',
    buttons: [],
  });

  const isTrackingRef = useRef<boolean>(false);
  const isPausedRef = useRef<boolean>(false);

  const {
    metrics,
    elapsedTime,
    updateMetrics,
    startMetricsInterval,
    stopMetricsInterval,
    resetMetrics,
  } = useLiveRunMetrics(isTracking, isTrackingRef, selectedActivity);

  useEffect(() => {
    AsyncStorage.getItem(SELECTED_ACTIVITY_KEY)
      .then((saved) => {
        const normalized = normalizeMovementActivityType(saved);
        if (normalized) setSelectedActivity(normalized);
      })
      .catch(() => {});
  }, []);

  // Roadstr-style cold-start GNSS warm-up while idle & in foreground only.
  // Immediately kills GNSS warmup + wipes live GPS fix & tile cache if app backgrounds while idle.
  useEffect(() => {
    if (isTracking) return;
    const unsub = aospLocationService.subscribeWarmup((snap) => {
      setGpsWarmup(snap);
      if (snap.location) {
        setLiveCursor({
          lat: snap.location.coords.latitude,
          lon: snap.location.coords.longitude,
          heading: snap.location.coords.heading,
          accuracy: snap.location.coords.accuracy,
        });
      }
    });
    aospLocationService.startWarmup().catch(() => {});

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (isTrackingRef.current) return;
      if (nextState !== 'active') {
        aospLocationService.stopWarmupImmediately().catch(() => {});
        setLiveCursor(null);
        encryptedVaultService.purgeTransientCaches().catch(() => {});
      } else {
        aospLocationService.startWarmup().catch(() => {});
      }
    });

    return () => {
      unsub();
      appStateSub.remove();
      if (!isTrackingRef.current) {
        aospLocationService.stopWarmup().catch(() => {});
      }
    };
  }, [isTracking]);

  // Keep live 2D route & cursor synced smoothly every second during active tracking
  useEffect(() => {
    if (!isTracking) return;
    const syncMap = () => {
      const route = simpleRunTracker.getRecordedRoute();
      setLiveRoute(route.length > 0 ? [...route] : []);
      const cur = simpleRunTracker.getCurrentCursor();
      if (cur) {
        setLiveCursor({
          lat: cur.lat,
          lon: cur.lon,
          heading: cur.heading,
          accuracy: cur.accuracy,
        });
      }
    };
    syncMap();
    const timer = setInterval(syncMap, 1200);
    return () => clearInterval(timer);
  }, [isTracking]);

  const handleSelectActivity = (activity: MovementActivityType) => {
    setSelectedActivity(activity);
    setSelectedPresetId(null);
    AsyncStorage.setItem(SELECTED_ACTIVITY_KEY, activity).catch(() => {});
  };

  useEffect(() => {
    isTrackingRef.current = isTracking;
    isPausedRef.current = isPaused;
  }, [isTracking, isPaused]);

  useEffect(() => {
    onWorkoutStateChange?.(isTracking);
  }, [isTracking, onWorkoutStateChange]);

  useActiveRunGuard(navigation, isTrackingRef, isPausedRef, () => setIsTracking(false));

  // Subscribe to two-way SpellboundOS watch actions (Pause / Resume / Lap / Stop / Note)
  useEffect(() => {
    const unsubscribe = spellboundNotificationService.subscribeWatchActions((ev) => {
      if (ev.action === 'pause' && isTrackingRef.current && !isPausedRef.current) {
        pauseTracking();
        Toast.show({
          type: 'info',
          text1: 'Paused from SpellboundOS',
          position: 'top',
          visibilityTime: 2200,
        });
      } else if (ev.action === 'resume' && isTrackingRef.current && isPausedRef.current) {
        resumeTracking();
        Toast.show({
          type: 'success',
          text1: 'Resumed from SpellboundOS',
          position: 'top',
          visibilityTime: 2200,
        });
      } else if (ev.action === 'lap' && isTrackingRef.current) {
        handleManualLap(true);
      } else if (ev.action === 'stop' && isTrackingRef.current) {
        stopTracking(true);
        Toast.show({
          type: 'info',
          text1: 'Finished from SpellboundOS',
          position: 'top',
          visibilityTime: 2500,
        });
      } else if (ev.action === 'note' && ev.replyText) {
        setWatchNote(ev.replyText);
        Toast.show({
          type: 'success',
          text1: 'Watch Note Attached',
          text2: ev.replyText,
          position: 'top',
          visibilityTime: 3000,
        });
      }
    });
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    InteractionManager.runAfterInteractions(() => {
      const restoreActiveSession = async () => {
        const restored = await simpleRunTracker.restoreSession();

        if (restored) {
          const activeSession = simpleRunTracker.getCurrentSession();
          if (activeSession?.activityType) {
            setSelectedActivity(activeSession.activityType);
          }
          setIsTracking(true);
          setIsPaused(simpleRunTracker.isCurrentlyPaused());
          updateMetrics();
          startMetricsInterval();
          return;
        }

        const autoRecoveryResult = await simpleRunTracker.checkAndAutoRecover();

        if (autoRecoveryResult.recovered && autoRecoveryResult.checkpoint) {
          const { checkpoint } = autoRecoveryResult;
          const recoveredActivity = getActivityConfig(checkpoint.activityType);
          setSelectedActivity(recoveredActivity.id);
          setIsTracking(true);
          setIsPaused(false);
          updateMetrics();
          startMetricsInterval();

          setAlertConfig({
            title: `${recoveredActivity.label} Resumed`,
            message: `Recovered ${(checkpoint.distance / 1000).toFixed(2)} km ${recoveredActivity.label.toLowerCase()} session that was interrupted.`,
            buttons: [{ text: 'OK', style: 'default' }],
          });
          setAlertVisible(true);
        }
      };

      restoreActiveSession();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleHoldComplete = async () => {
    startCountdown();
  };

  const proceedWithTracking = async () => {
    try {
      const activityConfig = getActivityConfig(selectedActivity);
      const preset = activityConfig.presets?.find((p) => p.id === selectedPresetId);
      setWatchNote(null);
      setLiveRoute([]);
      // Hand off smoothly from warmup to foreground service (5s grace keeps GNSS hot!)
      aospLocationService.stopWarmup().catch(() => {});
      await simpleRunTracker.startTracking(
        selectedActivity,
        preset?.meters,
        liveCursor
          ? {
              lat: liveCursor.lat,
              lon: liveCursor.lon,
              heading: liveCursor.heading,
              acc: liveCursor.accuracy,
              alt: gpsWarmup.location?.coords.altitude,
            }
          : null
      );
      initializeTracking();
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      setAlertConfig({
        title: 'Cannot Start Tracking',
        message: errorMessage,
        buttons: [
          { text: 'OK', style: 'default' },
          ...(Platform.OS === 'android'
            ? [
                {
                  text: 'Settings',
                  style: 'default' as const,
                  onPress: () => {
                    const { Linking } = require('react-native');
                    Linking.openSettings();
                  },
                },
              ]
            : []),
        ],
      });
      setAlertVisible(true);
    }
  };

  const initializeTracking = () => {
    setIsTracking(true);
    setIsPaused(false);
    updateMetrics();
    startMetricsInterval();
  };

  const pauseTracking = async () => {
    if (!isPausedRef.current) {
      try {
        await simpleRunTracker.pauseTracking();
        setIsPaused(true);
      } catch {
        setAlertConfig({
          title: 'Pause Failed',
          message: 'Could not pause tracking. Please try again.',
          buttons: [{ text: 'OK', style: 'default' }],
        });
        setAlertVisible(true);
      }
    }
  };

  const resumeTracking = async () => {
    if (isPausedRef.current) {
      try {
        await simpleRunTracker.resumeTracking();
        setIsPaused(false);
      } catch {
        setAlertConfig({
          title: 'Resume Failed',
          message: 'Could not resume tracking. Please try again.',
          buttons: [{ text: 'OK', style: 'default' }],
        });
        setAlertVisible(true);
      }
    }
  };

  const handleManualLap = (fromWatch = false) => {
    const lap = simpleRunTracker.recordManualLap();
    if (lap) {
      Toast.show({
        type: 'success',
        text1: fromWatch ? `Lap ${lap.lapNumber} (SpellboundOS)` : `Lap ${lap.lapNumber} Marked`,
        text2: `${(lap.distanceMeters / 1000).toFixed(2)} km • ${formatElapsedTime(lap.durationSec)}`,
        position: 'top',
        visibilityTime: 2200,
      });
    }
  };

  const requestSafeStop = () => {
    const activeLabel = getActivityConfig(selectedActivity).label;
    setAlertConfig({
      title: `Finish ${activeLabel}?`,
      message:
        'Save your workout encrypted on-device and review it before optionally publishing to Nostr.',
      buttons: [
        {
          text: 'Save & Review (Nostr)',
          style: 'default',
          onPress: () => {
            stopTracking(true);
          },
        },
        { text: 'Keep Tracking', style: 'cancel' },
        {
          text: 'Discard Workout',
          style: 'destructive',
          onPress: () => {
            discardTracking();
          },
        },
      ],
    });
    setAlertVisible(true);
  };

  const discardTracking = async () => {
    stopMetricsInterval();
    try {
      await simpleRunTracker.stopTracking();
      setIsTracking(false);
      setIsPaused(false);
      setLiveRoute([]);
      resetMetrics();
    } catch {
      setIsTracking(true);
    }
  };

  const stopTracking = async (alwaysSave = false) => {
    stopMetricsInterval();

    try {
      const session = await simpleRunTracker.stopTracking();
      setIsTracking(false);
      setIsPaused(false);
      setLiveRoute([]);

      if (
        session &&
        (alwaysSave ||
          (session.distance !== undefined && session.distance > MIN_WORKOUT_DISTANCE_METERS) ||
          (session.routePoints && session.routePoints.length >= 2))
      ) {
        showWorkoutSummary(session as RunSession);
      } else {
        resetMetrics();
      }
    } catch {
      setAlertConfig({
        title: 'Stop Failed',
        message: 'Could not stop tracking safely. Your session is still active.',
        buttons: [{ text: 'OK', style: 'default' }],
      });
      setAlertVisible(true);
      setIsTracking(true);
    }
  };

  const showWorkoutSummary = async (session: RunSession) => {
    const activityType = session.activityType || selectedActivity;
    const calories = activityMetricsService.estimateCalories(
      activityType,
      session.distance,
      session.duration,
      undefined,
      session.elevationGain || 0
    );
    // Canonical stored pace is always seconds per km (unit-independent)
    const pace =
      session.distance > 0 && session.duration > 0
        ? session.duration / (session.distance / 1000)
        : undefined;
    const terrain =
      session.terrain ?? inferTerrain(activityType, session.distance, session.elevationGain || 0);

    const summary = {
      type: activityType,
      distance: session.distance,
      duration: session.duration,
      calories,
      elevation: session.elevationGain || 0,
      elevationLoss: session.elevationLoss || 0,
      altitudeMin: session.altitudeMin,
      altitudeMax: session.altitudeMax,
      altitudeAvg: session.altitudeAvg,
      elevationProfile: session.elevationProfile,
      terrain,
      routePoints: session.routePoints,
      pace,
      speed: session.avgSpeedKmh,
      maxSpeed: session.maxSpeedKmh,
      splits: session.splits,
    };

    try {
      const startPosition = session.routePoints?.[0];
      const result = await LocalWorkoutStorageService.saveGPSWorkout({
        ...summary,
        notes: watchNote || undefined,
        raceDistance: selectedPresetId || undefined,
        startLatitude: startPosition?.lat,
        startLongitude: startPosition?.lon,
      });
      setWorkoutData({ ...summary, localWorkoutId: result.workoutId });
    } catch (error) {
      console.error('❌ Failed to save encrypted workout locally:', error);
      setWorkoutData(summary);
    }
    setSummaryModalVisible(true);
    resetMetrics();
  };

  const activeConfig = getActivityConfig(selectedActivity);

  const formattedSplits =
    simpleRunTracker.getCurrentSession()?.splits?.map((split: Split) => ({
      km: split.distanceKm || split.number,
      time: activityMetricsService.formatDuration(Math.round(split.splitTime)),
    })) || [];

  const secondaryMetrics: SecondaryMetric[] =
    activeConfig.primaryMetric === 'speed'
      ? [
          {
            value: metrics.speed ?? '0.0 km/h',
            label: 'Speed',
            icon: 'speedometer',
          },
          {
            value: metrics.averageSpeed ?? '0.0 km/h',
            label: 'Avg Speed',
            icon: 'analytics-outline',
          },
          {
            value: `+${metrics.elevation ?? '0 m'}`,
            label: 'Elev D+',
            icon: 'trending-up',
          },
          ...(metrics.elevationLoss && metrics.elevationLoss !== '0 m'
            ? [
                {
                  value: `-${metrics.elevationLoss}`,
                  label: 'Elev D-',
                  icon: 'trending-down' as const,
                },
              ]
            : [
                {
                  value: metrics.maxSpeed ?? '0.0 km/h',
                  label: 'Max Speed',
                  icon: 'flash-outline' as const,
                },
              ]),
        ]
      : [
          {
            value: metrics.pace ?? '--:--',
            label: 'Pace',
            icon: 'speedometer',
          },
          {
            value: `+${metrics.elevation ?? '0 m'}`,
            label: 'Elev D+',
            icon: 'trending-up',
          },
          ...(activeConfig.emphasizeElevation || (metrics.elevationLoss && metrics.elevationLoss !== '0 m')
            ? [
                {
                  value: `-${metrics.elevationLoss ?? '0 m'}`,
                  label: 'Elev D-',
                  icon: 'trending-down' as const,
                },
              ]
            : []),
        ];

  const distanceParts = metrics.distance.split(' ');
  const distanceValue = distanceParts[0] || '0.00';
  const distanceUnit = distanceParts[1] || 'km';

  // GPS Warmup badge presentation
  const gpsDotColor =
    gpsWarmup.phase === 'locked'
      ? theme.colors.success
      : gpsWarmup.phase === 'disabled'
      ? theme.colors.error
      : theme.colors.gold;

  const accuracyText =
    gpsWarmup.location?.coords.accuracy != null
      ? `±${Math.round(gpsWarmup.location.coords.accuracy)}m`
      : '';
  const satText =
    gpsWarmup.satellitesUsed > 0
      ? ` • ${gpsWarmup.satellitesUsed} sats`
      : gpsWarmup.satellitesInView > 0
      ? ` • ${gpsWarmup.satellitesInView} in view`
      : '';

  const gpsBadgeLabel =
    gpsWarmup.phase === 'locked'
      ? `GPS Locked ${accuracyText}${satText}`.trim()
      : gpsWarmup.phase === 'cached'
      ? `Warming GNSS${satText}`
      : gpsWarmup.phase === 'disabled'
      ? 'GPS Off'
      : `Acquiring GNSS${satText}`;

  return (
    <View style={styles.container}>
      <View style={styles.contentContainer}>
        {/* IDLE STATE — Sport selector, targets, centerpiece Hero Start Button & live GNSS lock status */}
        {!isTracking && !countdown && (
          <View style={styles.idleLayout}>
            <View style={styles.sportSelectorWrapper}>
              <View style={styles.selectorHeaderRow}>
                <Text style={styles.sportSectionTitle}>DISCIPLINE</Text>
                <Text style={[styles.selectedSportName, { color: activeConfig.accentColor }]}>
                  {activeConfig.label}
                </Text>
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.sportChipsContainer}
              >
                {MOVEMENT_ACTIVITY_LIST.map((sport) => {
                  const isSelected = sport.id === selectedActivity;
                  return (
                    <TouchableOpacity
                      key={sport.id}
                      style={[
                        styles.sportChip,
                        isSelected && {
                          borderColor: sport.accentColor,
                          backgroundColor: `${sport.accentColor}24`,
                        },
                      ]}
                      onPress={() => handleSelectActivity(sport.id)}
                      activeOpacity={0.8}
                    >
                      <Ionicons
                        name={sport.icon as any}
                        size={16}
                        color={isSelected ? sport.accentColor : theme.colors.textMuted}
                      />
                      <Text
                        style={[
                          styles.sportChipText,
                          isSelected && styles.sportChipTextActive,
                        ]}
                      >
                        {sport.shortLabel}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              {activeConfig.presets && activeConfig.presets.length > 0 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.presetChipsContainer}
                >
                  <TouchableOpacity
                    style={[
                      styles.presetChip,
                      selectedPresetId === null && styles.presetChipActive,
                    ]}
                    onPress={() => setSelectedPresetId(null)}
                  >
                    <Text
                      style={[
                        styles.presetChipText,
                        selectedPresetId === null && styles.presetChipTextActive,
                      ]}
                    >
                      Open
                    </Text>
                  </TouchableOpacity>
                  {activeConfig.presets.map((preset) => {
                    const active = selectedPresetId === preset.id;
                    return (
                      <TouchableOpacity
                        key={preset.id}
                        style={[styles.presetChip, active && styles.presetChipActive]}
                        onPress={() => setSelectedPresetId(active ? null : preset.id)}
                      >
                        <Text
                          style={[
                            styles.presetChipText,
                            active && styles.presetChipTextActive,
                          ]}
                        >
                          {preset.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              )}
            </View>

            {/* Optional 2D GPS Lock Preview Map when toggled by user (swipeable + recenter) */}
            {showIdleMapPreview && (
              <View style={styles.previewMapWrap}>
                <Kratos2DMap
                  mode="preview"
                  points={[]}
                  cursor={liveCursor}
                  height={186}
                  accentColor={activeConfig.accentColor}
                  showZoomControls={true}
                />
              </View>
            )}

            {/* Centerpiece Forged Hero Start Button */}
            <View
              style={[
                styles.idleCenteredContainer,
                showIdleMapPreview && styles.idleCenteredCompact,
              ]}
            >
              <HoldToStartButton
                label={`Start ${activeConfig.shortLabel}`}
                onHoldComplete={handleHoldComplete}
                disabled={false}
                holdDuration={1500}
                size={showIdleMapPreview ? 'default' : 'large'}
                accentColor={activeConfig.accentColor}
                iconName={activeConfig.icon}
              />

              <View
                style={[
                  styles.statusStrip,
                  showIdleMapPreview && styles.statusStripCompact,
                ]}
              >
                <TouchableOpacity
                  style={styles.statusPill}
                  onPress={() => aospLocationService.startWarmup().catch(() => {})}
                  activeOpacity={0.75}
                >
                  <View style={[styles.gpsDot, { backgroundColor: gpsDotColor }]} />
                  <Text style={styles.statusPillText}>{gpsBadgeLabel}</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.statusPill, showIdleMapPreview && styles.statusPillActive]}
                  onPress={() => setShowIdleMapPreview((v) => !v)}
                  activeOpacity={0.75}
                >
                  <Ionicons
                    name={showIdleMapPreview ? 'map' : 'map-outline'}
                    size={12}
                    color={theme.colors.violetBright}
                  />
                  <Text style={styles.statusPillText}>
                    {showIdleMapPreview ? 'Hide Map' : '2D Map'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )}

        {/* ACTIVE TRACKING HUD + LIVE 2D ROAD/TRAIL MAP */}
        {isTracking && (
          <ScrollView
            style={styles.scrollableContent}
            contentContainerStyle={styles.trackingScrollContent}
            showsVerticalScrollIndicator={false}
            scrollEnabled={!isMapDragging}
            nestedScrollEnabled={true}
          >
            <View style={styles.activeSportHeader}>
              <View style={[styles.livePill, isPaused && styles.pausedPill]}>
                <View style={[styles.liveDot, isPaused && styles.pausedDot]} />
                <Text style={styles.liveText}>{isPaused ? 'PAUSED' : 'LIVE'}</Text>
              </View>
              <View style={styles.activeSportBadge}>
                <Ionicons
                  name={activeConfig.icon as any}
                  size={15}
                  color={activeConfig.accentColor}
                />
                <Text style={[styles.activeSportText, { color: activeConfig.accentColor }]}>
                  {activeConfig.label.toUpperCase()}
                </Text>
              </View>
            </View>

            {/* Live Pure-2D Map with Roadstr Directional Cursor & Recorded Violet Route */}
            <View style={styles.liveMapWrap}>
              <Kratos2DMap
                mode="live"
                points={liveRoute}
                cursor={liveCursor}
                height={210}
                accentColor={activeConfig.accentColor}
                distanceLabel={metrics.distance}
                showZoomControls={true}
                onInteractionChange={setIsMapDragging}
              />
            </View>

            {watchNote && (
              <View style={styles.watchNoteChip}>
                <Ionicons name="watch-outline" size={13} color={theme.colors.violetBright} />
                <Text style={styles.watchNoteText} numberOfLines={1}>
                  Watch note: {watchNote}
                </Text>
              </View>
            )}

            <BatteryWarning />

            <HeroMetric
              primaryValue={distanceValue}
              primaryUnit={distanceUnit}
              secondaryValue={formatElapsedTime(elapsedTime)}
            />

            <SecondaryMetricRow metrics={secondaryMetrics} />

            <SplitsBar splits={formattedSplits} isVisible={formattedSplits.length > 0} />
          </ScrollView>
        )}

        <CountdownOverlay countdown={countdown} />

        {isTracking && (
          <TrackerControls
            isPaused={isPaused}
            onPause={pauseTracking}
            onResume={resumeTracking}
            onRequestSafeStop={requestSafeStop}
            onHoldFinishSave={() => stopTracking(true)}
            onLap={() => handleManualLap(false)}
          />
        )}

        {workoutData && (
          <WorkoutSummaryModal
            visible={summaryModalVisible}
            onClose={() => {
              setSummaryModalVisible(false);
              setWorkoutData(null);
            }}
            workout={workoutData}
          />
        )}

        <CustomAlert
          visible={alertVisible}
          title={alertConfig.title}
          message={alertConfig.message}
          buttons={alertConfig.buttons}
          onClose={() => setAlertVisible(false)}
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  contentContainer: {
    flex: 1,
    paddingTop: 4,
  },
  scrollableContent: {
    flex: 1,
  },
  idleLayout: {
    flex: 1,
    justifyContent: 'space-between',
  },
  sportSelectorWrapper: {
    paddingTop: 4,
  },
  selectorHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  sportSectionTitle: {
    color: theme.colors.textMuted,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.6,
  },
  selectedSportName: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  sportChipsContainer: {
    gap: 8,
    paddingVertical: 2,
  },
  sportChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.card,
  },
  sportChipText: {
    color: theme.colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  sportChipTextActive: {
    color: theme.colors.textBright,
    fontWeight: '700',
  },
  presetChipsContainer: {
    paddingTop: 10,
    gap: 8,
  },
  presetChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
  },
  presetChipActive: {
    borderColor: theme.colors.violetCore,
    backgroundColor: theme.colors.violetMuted,
  },
  presetChipText: {
    color: theme.colors.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  presetChipTextActive: {
    color: theme.colors.textBright,
    fontWeight: '700',
  },
  previewMapWrap: {
    marginTop: 10,
  },
  idleCenteredContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 12,
  },
  idleCenteredCompact: {
    paddingVertical: 4,
  },
  statusStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 14,
  },
  statusStripCompact: {
    marginTop: 8,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: theme.colors.card,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  statusPillActive: {
    borderColor: theme.colors.violetCore,
    backgroundColor: theme.colors.violetMuted,
  },
  gpsDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: theme.colors.success,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.textSecondary,
    letterSpacing: 0.3,
  },
  activeSportHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginTop: 8,
    marginBottom: 10,
  },
  liveMapWrap: {
    paddingHorizontal: 14,
    marginBottom: 4,
  },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(34, 197, 94, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(34, 197, 94, 0.45)',
  },
  pausedPill: {
    backgroundColor: 'rgba(245, 158, 11, 0.16)',
    borderColor: 'rgba(245, 158, 11, 0.45)',
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: theme.colors.success,
  },
  pausedDot: {
    backgroundColor: theme.colors.gold,
  },
  liveText: {
    fontSize: 10,
    fontWeight: '800',
    color: theme.colors.textBright,
    letterSpacing: 1.4,
  },
  activeSportBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  activeSportText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  watchNoteChip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: 6,
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: theme.colors.violetMuted,
    borderWidth: 1,
    borderColor: 'rgba(168, 85, 247, 0.35)',
  },
  watchNoteText: {
    fontSize: 12,
    color: theme.colors.text,
    maxWidth: 260,
  },
  trackingScrollContent: {
    paddingTop: 4,
    paddingBottom: 170,
  },
});
