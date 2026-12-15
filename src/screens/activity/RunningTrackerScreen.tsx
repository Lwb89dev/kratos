/**
 * RunningTrackerScreen - Kratos Multi-Sport AOSP GPS Tracker
 * - 10 movement disciplines with race presets
 * - Prominent Forged Reactor Hero Start Button
 * - High-contrast outdoor HUD with live elevation D+/D- & speed/pace
 * - Two-way SpellboundOS watch control listener (Pause/Resume/Lap/Stop/Note)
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
} from 'react-native';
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
import { spellboundNotificationService } from '../../services/native/SpellboundNotificationService';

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
    onWorkoutStateChange?.(isTracking && !isPaused);
  }, [isTracking, isPaused, onWorkoutStateChange]);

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
        stopTracking();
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
      await simpleRunTracker.startTracking(selectedActivity, preset?.meters);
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

  const stopTracking = async () => {
    stopMetricsInterval();

    try {
      const session = await simpleRunTracker.stopTracking();
      setIsTracking(false);
      setIsPaused(false);

      if (
        session &&
        session.distance !== undefined &&
        session.distance > MIN_WORKOUT_DISTANCE_METERS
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
      session.duration
    );
    const pace = activityMetricsService.calculatePace(
      session.distance,
      session.duration
    );

    const summary = {
      type: activityType,
      distance: session.distance,
      duration: session.duration,
      calories,
      elevation: session.elevationGain || 0,
      elevationLoss: session.elevationLoss || 0,
      pace,
      speed: session.avgSpeedKmh,
      maxSpeed: session.maxSpeedKmh,
      splits: session.splits,
    };

    try {
      const startPosition = session.gpsPoints?.[0];
      const result = await LocalWorkoutStorageService.saveGPSWorkout({
        ...summary,
        notes: watchNote || undefined,
        raceDistance: selectedPresetId || undefined,
        startLatitude: startPosition?.latitude,
        startLongitude: startPosition?.longitude,
      });
      setWorkoutData({ ...summary, localWorkoutId: result.workoutId });
    } catch (error) {
      console.error('❌ Failed to save workout locally:', error);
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

  return (
    <View style={styles.container}>
      <View style={styles.contentContainer}>
        {/* IDLE STATE — Sport selector, optional targets, and centerpiece Hero Start Button */}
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

            {/* Centerpiece Forged Hero Start Button */}
            <View style={styles.idleCenteredContainer}>
              <HoldToStartButton
                label={`Start ${activeConfig.shortLabel}`}
                onHoldComplete={handleHoldComplete}
                disabled={false}
                holdDuration={1500}
                size="large"
                accentColor={activeConfig.accentColor}
                iconName={activeConfig.icon}
              />

              <View style={styles.statusStrip}>
                <View style={styles.statusPill}>
                  <View style={styles.gpsDot} />
                  <Text style={styles.statusPillText}>AOSP GPS</Text>
                </View>
                <View style={styles.statusPill}>
                  <Ionicons name="watch-outline" size={12} color={theme.colors.violetBright} />
                  <Text style={styles.statusPillText}>SpellboundOS Link</Text>
                </View>
              </View>
            </View>
          </View>
        )}

        {/* ACTIVE TRACKING HUD */}
        {isTracking && (
          <ScrollView
            style={styles.scrollableContent}
            contentContainerStyle={styles.trackingScrollContent}
            showsVerticalScrollIndicator={false}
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
            onStop={stopTracking}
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
  idleCenteredContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 14,
  },
  statusStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 14,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: theme.colors.card,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  gpsDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: theme.colors.success,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: '600',
    color: theme.colors.textSecondary,
    letterSpacing: 0.3,
  },
  activeSportHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginTop: 12,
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
    paddingTop: 8,
    paddingBottom: 170,
  },
});
