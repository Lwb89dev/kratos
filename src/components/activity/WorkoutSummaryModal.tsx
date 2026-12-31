/**
 * WorkoutSummaryModal - Post-workout 2D Route Map, Telemetry & Privacy-First Nostr Publishing
 *
 * Displays:
 * - Pure-2D recorded route map (Kratos2DMap summary mode) + altitude profile sparkline
 * - Distance, Time, Pace/Speed, Calories, Altitude Min/Max, Elevation D+/D-, Splits
 * - Auto-inferred & editable Terrain pill (Flat / Rolling / Hilly / Mountain / Trail / Paved)
 * - Encrypted-at-rest AndroidKeyStore AES-256-GCM confirmation badge
 * - Explicit "Include Route Map on Nostr" privacy toggle:
 *     - ON  -> publishes kind 1301 + kind 33301 route map (polyline + GeoJSON)
 *     - OFF -> hides map & strips ALL GPS coordinates, publishing distance & stats only
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { removeRouteMapFromNostr } from '../../services/nostr/removeRouteMap';
import { REMOVE_MAP_CONFIRM, REMOVE_MAP_LABEL, showRemoveMapResult } from './routeMapRemovalUi';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { theme } from '../../styles/theme';
import type { PublishableWorkout } from '../../services/nostr/workoutPublishingService';
import type { Split } from '../../services/activity/SplitTrackingService';
import TTSAnnouncementService from '../../services/activity/TTSAnnouncementService';
import { activityMetricsService } from '../../services/activity/ActivityMetricsService';
import { describeDelivery, publishRun } from '../../services/nostr/publishRun';
import type { RelayDelivery } from '../../services/nostr/relayRebroadcast';
import WorkoutStatusTracker from '../../services/fitness/WorkoutStatusTracker';
import LocalWorkoutStorageService from '../../services/fitness/LocalWorkoutStorageService';
import { PostingErrorBoundary } from '../ui/PostingErrorBoundary';
import { ThemedSwitch } from '../ui/ThemedSwitch';
import { Kratos2DMap } from '../map/Kratos2DMap';
import { ElevationProfileChart } from '../map/ElevationProfileChart';
import { NostrPublishPreviewModal } from './NostrPublishPreviewModal';
import { useUnitPreference } from '../../hooks/useUnitPreference';
import {
  formatSpeedValue,
  getActivityConfig,
  type MovementActivityType,
} from '../../config/activities';
import {
  TERRAIN_LIST,
  inferTerrain,
  type RoutePoint,
  type TerrainType,
} from '../../utils/routeGeometry';
import { spellboundNotificationService } from '../../services/native/SpellboundNotificationService';
import { WarriorBadgeStorageService } from '../../services/badges/WarriorBadgeStorageService';
import type { WarriorBadgeDefinition } from '../../config/warriorBadges';
import { BadgeUnlockModal } from '../badges/BadgeUnlockModal';

type PublishState =
  | 'ready'
  | 'publishing'
  | 'published'
  | 'failed'
  | 'local'
  | 'unsaved';

interface WorkoutSummaryModalProps {
  visible: boolean;
  onClose: () => void;
  workout: {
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
  };
}

export const WorkoutSummaryModal: React.FC<WorkoutSummaryModalProps> = ({
  visible,
  onClose,
  workout,
}) => {
  const { isMetric, paceLabel, speedLabel } = useUnitPreference();
  const hasAnyLocation = (workout.routePoints?.length ?? 0) >= 1;
  const hasRoute = (workout.routePoints?.length ?? 0) >= 2;
  // Privacy-by-Default: GPS route map sharing starts OFF & Home Privacy Zone (250m trim) starts ON
  const [includeRouteMap, setIncludeRouteMap] = useState<boolean>(false);
  const [privacyZoneEnabled, setPrivacyZoneEnabled] = useState<boolean>(true);
  const [showPublishPreview, setShowPublishPreview] = useState<boolean>(false);
  const [terrain, setTerrain] = useState<TerrainType>(
    workout.terrain ?? inferTerrain(workout.type, workout.distance, workout.elevation || 0)
  );
  const [publishState, setPublishState] = useState<PublishState>('ready');
  const [publishedWithMap, setPublishedWithMap] = useState<boolean>(false);
  const [delivery, setDelivery] = useState<RelayDelivery | undefined>();
  const [isMapDragging, setIsMapDragging] = useState<boolean>(false);
  const [newlyUnlockedBadges, setNewlyUnlockedBadges] = useState<WarriorBadgeDefinition[]>([]);
  const [removingMap, setRemovingMap] = useState<boolean>(false);
  const publishingRef = useRef(false);

  useEffect(() => {
    setIncludeRouteMap(false);
    setPrivacyZoneEnabled(true);
    setShowPublishPreview(false);
    setTerrain(
      workout.terrain ?? inferTerrain(workout.type, workout.distance, workout.elevation || 0)
    );
  }, [workout]);

  const activityConfig = getActivityConfig(workout.type);

  const formatDistance = (meters: number): string =>
    isMetric
      ? `${(meters / 1000).toFixed(2)} km`
      : `${(meters * 0.000621371).toFixed(2)} mi`;

  const formatDuration = (seconds: number): string => {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);
    const mmss = `${minutes.toString().padStart(hours > 0 ? 2 : 1, '0')}:${secs
      .toString()
      .padStart(2, '0')}`;
    return hours > 0 ? `${hours}:${mmss}` : mmss;
  };

  const formatAltitude = (m?: number): string => {
    if (m === undefined) return '--';
    return isMetric ? `${Math.round(m)} m` : `${Math.round(m * 3.28084)} ft`;
  };

  const createPublishableWorkout = async (workoutId: string): Promise<PublishableWorkout> => {
    const npub = await AsyncStorage.getItem('@runstr:npub');
    const stored = await LocalWorkoutStorageService.getWorkoutById(workoutId);
    return {
      id: workoutId,
      userId: npub || 'unknown',
      type: workout.type,
      startTime:
        stored?.startTime ?? new Date(Date.now() - workout.duration * 1000).toISOString(),
      endTime: stored?.endTime ?? new Date().toISOString(),
      duration: workout.duration,
      distance: workout.distance,
      calories: workout.calories,
      source: 'gps_tracker',
      syncedAt: new Date().toISOString(),
      sourceApp: 'Kratos',
      elevationGain: workout.elevation,
      elevationLoss: workout.elevationLoss,
      altitudeMin: workout.altitudeMin,
      altitudeMax: workout.altitudeMax,
      altitudeAvg: workout.altitudeAvg,
      terrain,
      // Privacy guard: strip coordinates entirely when user toggles route map OFF
      routePoints: includeRouteMap ? workout.routePoints : undefined,
      includeRouteMap: includeRouteMap && hasRoute,
      privacyZoneEnabled,
      speed: workout.speed,
      maxSpeed: workout.maxSpeed,
      unitSystem: isMetric ? 'metric' : 'imperial',
      canSyncToNostr: true,
      metadata: {
        title: activityConfig.kind1301Title,
        sourceApp: 'Kratos',
        notes:
          stored?.notes ||
          `Tracked ${formatDistance(workout.distance)} ${activityConfig.label.toLowerCase()} with Kratos`,
      },
      pace: workout.pace,
      splits: workout.splits,
    };
  };

  const publish = useCallback(async () => {
    const workoutId = workout.localWorkoutId;
    if (!workoutId || publishingRef.current) return;
    publishingRef.current = true;
    setPublishState('publishing');
    const shareMap = includeRouteMap && hasRoute;
    const result = await publishRun(await createPublishableWorkout(workoutId));
    if (result.status === 'published') {
      setPublishedWithMap(shareMap);
      setDelivery(result.delivery);
      setPublishState('published');
      setShowPublishPreview(false);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } else if (result.status === 'noSigner') {
      setPublishState('local');
      setShowPublishPreview(false);
    } else {
      setPublishState('failed');
      setShowPublishPreview(false);
    }
    publishingRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workout, includeRouteMap, privacyZoneEnabled, hasRoute, terrain]);

  const confirmRemoveMap = () => {
    const workoutId = workout.localWorkoutId;
    if (!workoutId || removingMap) return;
    Alert.alert(REMOVE_MAP_CONFIRM.title, REMOVE_MAP_CONFIRM.message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: REMOVE_MAP_CONFIRM.confirm,
        style: 'destructive',
        onPress: async () => {
          setRemovingMap(true);
          const result = await removeRouteMapFromNostr(workoutId);
          setRemovingMap(false);
          showRemoveMapResult(result);
          if (result.status === 'removed' || result.status === 'removedNotReposted') {
            setPublishedWithMap(false);
            setIncludeRouteMap(false);
          }
          if (result.status === 'removedNotReposted') setPublishState('ready');
        },
      },
    ]);
  };

  // Check if already published; never auto-publish a route map without user toggling/confirming
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    (async () => {
      if (!workout.localWorkoutId) {
        setPublishState('unsaved');
        return;
      }
      const status = await WorkoutStatusTracker.getStatus(workout.localWorkoutId);
      if (cancelled) return;
      if (status.postedToNostr) {
        setPublishState('published');
        return;
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setPublishState('ready');

      // Reconcile Warrior Badges locally (encrypted vault, monotonic) & celebrate new unlocks
      WarriorBadgeStorageService.syncWithLocalWorkouts()
        .then((res) => {
          if (!cancelled && res.newlyUnlocked.length > 0) {
            setNewlyUnlockedBadges(res.newlyUnlocked);
          }
        })
        .catch(() => {});
    })();
    return () => {
      cancelled = true;
    };
  }, [visible, workout.localWorkoutId]);

  // Listen for SpellboundOS watch summary actions (Publish Nostr / Keep Local)
  useEffect(() => {
    if (!visible) return;
    return spellboundNotificationService.subscribeWatchActions((ev) => {
      if (ev.action === 'publish_nostr') {
        // Open visual post/map preview instead of silently broadcasting location
        setShowPublishPreview(true);
      } else if (ev.action === 'keep_local') {
        onClose();
      }
    });
  }, [visible, publish, onClose]);

  // Voice recap
  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(async () => {
      await TTSAnnouncementService.announceSummary(workout);
    }, 500);
    return () => {
      clearTimeout(timer);
      TTSAnnouncementService.stopSpeaking();
    };
  }, [visible, workout]);

  const primaryPaceOrSpeed =
    activityConfig.primaryMetric === 'speed' && workout.speed !== undefined
      ? `${formatSpeedValue(workout.speed, isMetric ? 'metric' : 'imperial')} ${speedLabel}`
      : workout.pace !== undefined
      ? (() => {
          // Canonical stored pace is seconds/km; guard legacy minutes/km (< 60)
          const secPerKm = workout.pace < 60 ? workout.pace * 60 : workout.pace;
          return `${activityMetricsService.formatPace(
            isMetric ? secPerKm : secPerKm * 1.60934
          )} ${paceLabel}`;
        })()
      : '--';

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <PostingErrorBoundary onClose={onClose} fallbackTitle="Summary Error">
        <View style={styles.overlay}>
          <View style={styles.sheet}>
            {/* Top Header */}
            <View style={styles.header}>
              <View style={styles.headerLeft}>
                <View style={[styles.sportIconWrap, { borderColor: `${activityConfig.accentColor}66` }]}>
                  <Ionicons
                    name={activityConfig.icon as any}
                    size={18}
                    color={activityConfig.accentColor}
                  />
                </View>
                <View>
                  <Text style={styles.headerTitle}>{activityConfig.label} Complete</Text>
                  <View style={styles.vaultRow}>
                    <Ionicons name="lock-closed" size={11} color={theme.colors.success} />
                    <Text style={styles.vaultText}>Encrypted on-device (AES-256-GCM)</Text>
                  </View>
                </View>
              </View>
              <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
                <Ionicons name="close" size={20} color={theme.colors.text} />
              </TouchableOpacity>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.scrollContent}
              scrollEnabled={!isMapDragging}
            >
              {/* Recorded 2D Route Map — ALWAYS visible locally to the user with glowing colored trail */}
              {hasAnyLocation && (
                <View style={styles.mapContainer}>
                  <Kratos2DMap
                    mode="summary"
                    points={workout.routePoints || []}
                    height={224}
                    accentColor={activityConfig.accentColor}
                    distanceLabel={formatDistance(workout.distance)}
                    showZoomControls={true}
                    onInteractionChange={setIsMapDragging}
                  />
                  {/* Non-blocking Nostr privacy pill in bottom-left above scale bar */}
                  <View
                    pointerEvents="none"
                    style={[
                      styles.nostrMapBadge,
                      includeRouteMap && hasRoute
                        ? styles.nostrMapBadgePublic
                        : styles.nostrMapBadgePrivate,
                    ]}
                  >
                    <Ionicons
                      name={includeRouteMap && hasRoute ? 'globe-outline' : 'lock-closed'}
                      size={11}
                      color={includeRouteMap && hasRoute ? '#FDE68A' : '#4ADE80'}
                    />
                    <Text
                      style={[
                        styles.nostrMapBadgeText,
                        includeRouteMap && hasRoute && { color: '#FDE68A' },
                      ]}
                    >
                      {includeRouteMap && hasRoute ? 'Nostr Map ON' : 'Local Vault Only'}
                    </Text>
                  </View>
                </View>
              )}

              {/* Altitude Profile Sparkline */}
              {workout.elevationProfile && workout.elevationProfile.length >= 2 && (
                <ElevationProfileChart
                  profile={workout.elevationProfile}
                  minM={workout.altitudeMin}
                  maxM={workout.altitudeMax}
                  gainM={workout.elevation}
                  lossM={workout.elevationLoss}
                  isMetric={isMetric}
                />
              )}

              {/* Core Telemetry Grid */}
              <View style={styles.metricsGrid}>
                <View style={styles.metricTile}>
                  <Text style={styles.metricLabel}>DISTANCE</Text>
                  <Text style={styles.metricValue}>{formatDistance(workout.distance)}</Text>
                </View>
                <View style={styles.metricTile}>
                  <Text style={styles.metricLabel}>DURATION</Text>
                  <Text style={styles.metricValue}>{formatDuration(workout.duration)}</Text>
                </View>
                <View style={styles.metricTile}>
                  <Text style={styles.metricLabel}>
                    {activityConfig.primaryMetric === 'speed' ? 'AVG SPEED' : 'AVG PACE'}
                  </Text>
                  <Text style={styles.metricValue}>{primaryPaceOrSpeed}</Text>
                </View>
                <View style={styles.metricTile}>
                  <Text style={styles.metricLabel}>CALORIES</Text>
                  <Text style={styles.metricValue}>{Math.round(workout.calories)} kcal</Text>
                </View>
                <View style={styles.metricTile}>
                  <Text style={styles.metricLabel}>ELEV D+ / D-</Text>
                  <Text style={styles.metricValue}>
                    +{formatAltitude(workout.elevation ?? 0)} / -{formatAltitude(workout.elevationLoss ?? 0)}
                  </Text>
                </View>
                <View style={styles.metricTile}>
                  <Text style={styles.metricLabel}>ALTITUDE</Text>
                  <Text style={styles.metricValue}>
                    {workout.altitudeMin !== undefined && workout.altitudeMax !== undefined
                      ? `${formatAltitude(workout.altitudeMin)}–${formatAltitude(workout.altitudeMax)}`
                      : '--'}
                  </Text>
                </View>
              </View>

              {/* Terrain Selector */}
              <View style={styles.sectionBlock}>
                <Text style={styles.sectionEyebrow}>TERRAIN</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.terrainRow}
                >
                  {TERRAIN_LIST.map((item) => {
                    const active = terrain === item.id;
                    return (
                      <TouchableOpacity
                        key={item.id}
                        style={[styles.terrainChip, active && styles.terrainChipActive]}
                        onPress={() => {
                          setTerrain(item.id);
                          if (workout.localWorkoutId) {
                            LocalWorkoutStorageService.updateWorkoutFields(
                              workout.localWorkoutId,
                              { terrain: item.id }
                            ).catch(() => {});
                          }
                        }}
                        activeOpacity={0.8}
                      >
                        <Text
                          style={[
                            styles.terrainChipText,
                            active && styles.terrainChipTextActive,
                          ]}
                        >
                          {item.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>

              {/* Privacy Toggle for Nostr Route Map */}
              {hasRoute && (
                <View style={styles.privacyToggleCard}>
                  <View style={styles.privacyTextCol}>
                    <View style={styles.privacyTitleRow}>
                      <Ionicons
                        name={includeRouteMap ? 'map' : 'shield-checkmark'}
                        size={15}
                        color={includeRouteMap ? theme.colors.violetBright : theme.colors.success}
                      />
                      <Text style={styles.privacyTitle}>Include Route Map on Nostr</Text>
                    </View>
                    <Text style={styles.privacySub}>
                      {includeRouteMap
                        ? 'Publishes kind 1301 + kind 33301 route map (polyline & GeoJSON)'
                        : 'Map stripped — publishes distance, time, elevation, terrain & calories only'}
                    </Text>
                  </View>
                  <ThemedSwitch
                    value={includeRouteMap}
                    onValueChange={setIncludeRouteMap}
                    disabled={publishState === 'publishing'}
                  />
                </View>
              )}

              {/* Publish Status / Actions */}
              {publishState === 'published' ? (
                <View style={styles.publishedBanner}>
                  <Ionicons name="checkmark-circle" size={20} color={theme.colors.success} />
                  <Text style={styles.publishedText}>
                    {publishedWithMap
                      ? 'Published to Nostr with 2D Route Map (kind 1301 + 33301)'
                      : 'Published to Nostr (distance & stats only — map kept private)'}
                  </Text>
                </View>
              ) : (
                <TouchableOpacity
                  onPress={() => setShowPublishPreview(true)}
                  disabled={publishState === 'publishing' || publishState === 'unsaved'}
                  activeOpacity={0.85}
                  style={styles.publishBtnWrap}
                >
                  <LinearGradient
                    colors={['#A855F7', '#8B5CF6', '#6D28D9']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={styles.publishBtn}
                  >
                    {publishState === 'publishing' ? (
                      <>
                        <ActivityIndicator size="small" color="#FFFFFF" />
                        <Text style={styles.publishBtnText}>Publishing to Nostr...</Text>
                      </>
                    ) : (
                      <>
                        <Ionicons name="eye-outline" size={18} color="#FFFFFF" />
                        <Text style={styles.publishBtnText}>
                          {includeRouteMap && hasRoute
                            ? 'Preview Post + Map before Publishing'
                            : 'Preview Post (Stats Only)'}
                        </Text>
                      </>
                    )}
                  </LinearGradient>
                </TouchableOpacity>
              )}

              {publishState === 'published' && (
                <Text style={styles.deliveryHint}>{describeDelivery(delivery)}</Text>
              )}

              {/* Undo a map shared by mistake */}
              {publishState === 'published' && publishedWithMap && (
                <TouchableOpacity
                  onPress={confirmRemoveMap}
                  disabled={removingMap}
                  activeOpacity={0.85}
                  style={styles.removeMapBtn}
                >
                  {removingMap ? (
                    <ActivityIndicator size="small" color="#FCA5A5" />
                  ) : (
                    <>
                      <Ionicons name="eye-off-outline" size={15} color="#FCA5A5" />
                      <Text style={styles.removeMapText}>{REMOVE_MAP_LABEL}</Text>
                    </>
                  )}
                </TouchableOpacity>
              )}

              {publishState === 'failed' && (
                <Text style={styles.errorHint}>
                  Relay publish failed — your encrypted workout is safely stored on-device. Tap to retry.
                </Text>
              )}
              {publishState === 'local' && (
                <Text style={styles.errorHint}>
                  No Nostr signer available — workout saved encrypted on this device.
                </Text>
              )}

              <TouchableOpacity style={styles.doneBtn} onPress={onClose} activeOpacity={0.8}>
                <Text style={styles.doneBtnText}>
                  {publishState === 'published' ? 'Done' : 'Keep Local Encrypted Only'}
                </Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>

        <NostrPublishPreviewModal
          visible={showPublishPreview}
          data={{
            activityType: workout.type,
            distanceMeters: workout.distance,
            durationSeconds: workout.duration,
            calories: workout.calories,
            elevationGain: workout.elevation,
            elevationLoss: workout.elevationLoss,
            terrain,
            routePoints: workout.routePoints,
            isMetric,
          }}
          includeRouteMap={includeRouteMap}
          onToggleRouteMap={setIncludeRouteMap}
          privacyZoneEnabled={privacyZoneEnabled}
          onTogglePrivacyZone={setPrivacyZoneEnabled}
          isPublishing={publishState === 'publishing'}
          onCancel={() => setShowPublishPreview(false)}
          onConfirmPublish={publish}
        />

        <BadgeUnlockModal
          visible={newlyUnlockedBadges.length > 0}
          badges={newlyUnlockedBadges}
          onClose={() => setNewlyUnlockedBadges([])}
        />
      </PostingErrorBoundary>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: theme.colors.modalOverlay,
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: theme.colors.cardBackground,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.35)',
    maxHeight: '92%',
    paddingTop: 18,
    paddingHorizontal: 18,
    paddingBottom: 24,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  sportIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: theme.colors.violetMuted,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: theme.colors.textBright,
  },
  vaultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  vaultText: {
    fontSize: 11,
    fontWeight: '600',
    color: theme.colors.textSecondary,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingBottom: 16,
  },
  mapContainer: {
    position: 'relative',
    borderRadius: 18,
    overflow: 'hidden',
  },
  nostrMapBadge: {
    position: 'absolute',
    bottom: 30,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  nostrMapBadgePrivate: {
    backgroundColor: 'rgba(10, 26, 18, 0.88)',
    borderColor: 'rgba(74, 222, 128, 0.45)',
  },
  nostrMapBadgePublic: {
    backgroundColor: 'rgba(42, 24, 10, 0.9)',
    borderColor: 'rgba(251, 191, 36, 0.55)',
  },
  nostrMapBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#BBF7D0',
    letterSpacing: 0.3,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 12,
  },
  metricTile: {
    flexGrow: 1,
    flexBasis: '45%',
    backgroundColor: theme.colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingVertical: 11,
    paddingHorizontal: 12,
  },
  metricLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: theme.colors.textMuted,
    letterSpacing: 1.2,
    marginBottom: 4,
  },
  metricValue: {
    fontSize: 16,
    fontWeight: '800',
    color: theme.colors.textBright,
    fontVariant: ['tabular-nums'],
  },
  sectionBlock: {
    marginTop: 14,
  },
  sectionEyebrow: {
    fontSize: 10,
    fontWeight: '800',
    color: theme.colors.textMuted,
    letterSpacing: 1.4,
    marginBottom: 8,
  },
  terrainRow: {
    gap: 8,
  },
  terrainChip: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 11,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  terrainChipActive: {
    backgroundColor: theme.colors.violetMuted,
    borderColor: theme.colors.violetCore,
  },
  terrainChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.textSecondary,
  },
  terrainChipTextActive: {
    color: theme.colors.textBright,
    fontWeight: '700',
  },
  privacyToggleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginTop: 14,
    padding: 14,
    borderRadius: 16,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.3)',
  },
  privacyTextCol: {
    flex: 1,
  },
  privacyTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 3,
  },
  privacyTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.textBright,
  },
  privacySub: {
    fontSize: 11,
    color: theme.colors.textSecondary,
    lineHeight: 16,
  },
  publishBtnWrap: {
    marginTop: 16,
    borderRadius: 15,
    overflow: 'hidden',
  },
  publishBtn: {
    height: 52,
    borderRadius: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  publishBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  publishedBanner: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 13,
    borderRadius: 14,
    backgroundColor: 'rgba(34, 197, 94, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(34, 197, 94, 0.35)',
  },
  publishedText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: '#BBF7D0',
    lineHeight: 17,
  },
  removeMapBtn: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.45)',
  },
  removeMapText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FCA5A5',
  },
  deliveryHint: {
    marginTop: 8,
    fontSize: 12,
    color: theme.colors.textMuted,
    textAlign: 'center',
  },
  errorHint: {
    marginTop: 8,
    fontSize: 12,
    color: '#FCA5A5',
    textAlign: 'center',
  },
  doneBtn: {
    marginTop: 10,
    height: 46,
    borderRadius: 13,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.textSecondary,
  },
});
