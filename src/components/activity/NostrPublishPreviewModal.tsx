/**
 * NostrPublishPreviewModal - Mandatory Pre-Publish Public Post Preview & Anti-Doxxing Gate
 *
 * Shown BEFORE every Nostr workout broadcast (both post-workout and from History) so the
 * user sees the EXACT public post — including a live 2D map preview & explicit doxxing
 * warning whenever GPS route sharing is enabled.
 */

import React from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../../styles/theme';
import { Kratos2DMap } from '../map/Kratos2DMap';
import { ThemedSwitch } from '../ui/ThemedSwitch';
import { getActivityConfig } from '../../config/activities';
import {
  applyRoutePrivacyZone,
  DEFAULT_PRIVACY_ZONE_METERS,
  encodeGeohash,
  TERRAIN_CATALOG,
  type RoutePoint,
  type TerrainType,
} from '../../utils/routeGeometry';

export interface PublishPreviewData {
  activityType: string;
  distanceMeters: number;
  durationSeconds: number;
  calories?: number;
  elevationGain?: number;
  elevationLoss?: number;
  terrain?: TerrainType;
  notes?: string;
  routePoints?: RoutePoint[];
  isMetric: boolean;
}

interface NostrPublishPreviewModalProps {
  visible: boolean;
  data: PublishPreviewData | null;
  includeRouteMap: boolean;
  onToggleRouteMap: (next: boolean) => void;
  privacyZoneEnabled: boolean;
  onTogglePrivacyZone: (next: boolean) => void;
  isPublishing: boolean;
  onCancel: () => void;
  onConfirmPublish: () => void;
}

const fmtDuration = (sec: number): string => {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const mmss = `${String(m).padStart(h > 0 ? 2 : 1, '0')}:${String(s).padStart(2, '0')}`;
  return h > 0 ? `${h}:${mmss}` : mmss;
};

export const NostrPublishPreviewModal: React.FC<NostrPublishPreviewModalProps> = ({
  visible,
  data,
  includeRouteMap,
  onToggleRouteMap,
  privacyZoneEnabled,
  onTogglePrivacyZone,
  isPublishing,
  onCancel,
  onConfirmPublish,
}) => {
  if (!data) return null;

  const activity = getActivityConfig(data.activityType);
  const hasRoute = (data.routePoints?.length ?? 0) >= 2;
  const trimmedRoute =
    hasRoute && privacyZoneEnabled
      ? applyRoutePrivacyZone(data.routePoints!, DEFAULT_PRIVACY_ZONE_METERS)
      : data.routePoints ?? [];
  const trimmedTooShort = includeRouteMap && hasRoute && privacyZoneEnabled && trimmedRoute.length < 2;
  const exposingMap = includeRouteMap && hasRoute && trimmedRoute.length >= 2;

  const distLabel = data.isMetric
    ? `${(data.distanceMeters / 1000).toFixed(2)} km`
    : `${(data.distanceMeters * 0.000621371).toFixed(2)} mi`;

  const anchorPt = exposingMap
    ? trimmedRoute[Math.floor(trimmedRoute.length / 2)] || trimmedRoute[0]
    : null;
  const previewGeohash = anchorPt
    ? encodeGeohash(anchorPt.lat, anchorPt.lon, privacyZoneEnabled ? 5 : 6)
    : null;
  const postText =
    data.notes?.trim() ||
    `Tracked ${distLabel} ${activity.label.toLowerCase()} with Kratos`;

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onCancel}>
      <View style={styles.overlay}>
        <View style={styles.dialog}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerTitleRow}>
              <Ionicons
                name={exposingMap ? 'warning' : 'eye-outline'}
                size={20}
                color={exposingMap ? '#F87171' : theme.colors.violetBright}
              />
              <Text style={styles.headerTitle}>Public Nostr Post Preview</Text>
            </View>
            <TouchableOpacity onPress={onCancel} disabled={isPublishing} style={styles.closeBtn}>
              <Ionicons name="close" size={18} color={theme.colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollBody}>
            {/* Anti-Doxxing Banner OR Safe Privacy Shield */}
            {exposingMap ? (
              <View style={styles.dangerBanner}>
                <View style={styles.dangerHeader}>
                  <Ionicons name="location" size={18} color="#FCA5A5" />
                  <Text style={styles.dangerTitle}>
                    {privacyZoneEnabled
                      ? 'PUBLIC ROUTE — 250m HOME PRIVACY ZONE ON'
                      : 'EXACT START/FINISH EXPOSURE — HIGH DOXXING RISK'}
                  </Text>
                </View>
                <Text style={styles.dangerText}>
                  {privacyZoneEnabled
                    ? `Your trimmed GPS route (first & last ${DEFAULT_PRIVACY_ZONE_METERS}m stripped, ~11m grid, coarse geohash ${previewGeohash}) will be broadcast PUBLICLY to Nostr relays (kind 1301 + 33301). Relays cannot reliably delete published events.`
                    : `Privacy Zone is OFF: your EXACT starting and finishing coordinates (e.g. home/work) and geohash (${previewGeohash}) will be broadcast PUBLICLY to Nostr relays and cannot be deleted.`}
                </Text>
              </View>
            ) : trimmedTooShort ? (
              <View style={styles.safeBanner}>
                <Ionicons name="shield-checkmark" size={18} color="#4ADE80" />
                <Text style={styles.safeText}>
                  Home Privacy Zone Protected — Route is shorter than {DEFAULT_PRIVACY_ZONE_METERS * 2}m,
                  so the map was stripped automatically to prevent leaking your start/finish address.
                </Text>
              </View>
            ) : (
              <View style={styles.safeBanner}>
                <Ionicons name="shield-checkmark" size={18} color="#4ADE80" />
                <Text style={styles.safeText}>
                  Location Private — Zero GPS coordinates, polyline, altitude ASL, or geohash will be
                  published. Only workout metrics leave your device.
                </Text>
              </View>
            )}

            {/* Simulated Public Nostr Post Card */}
            <View style={[styles.postCard, exposingMap && styles.postCardWarning]}>
              <View style={styles.postCardTop}>
                <View style={styles.kindBadge}>
                  <Text style={styles.kindBadgeText}>
                    {exposingMap ? 'PUBLIC • kind 1301 + 33301' : 'PUBLIC • kind 1301'}
                  </Text>
                </View>
                <Text style={styles.sportTag}>#{activity.kind1301Hashtag}</Text>
              </View>

              <Text style={styles.postBody}>{postText}</Text>

              {/* Visible Map Preview of the EXACT public polyline that leaves the device */}
              {exposingMap && trimmedRoute.length >= 2 && (
                <View style={styles.mapPreviewWrap}>
                  <Kratos2DMap
                    mode="summary"
                    points={trimmedRoute}
                    height={165}
                    accentColor={privacyZoneEnabled ? '#F97316' : '#EF4444'}
                    distanceLabel={distLabel}
                    showZoomControls={false}
                  />
                  <View style={styles.exposedStamp}>
                    <Ionicons name="globe-outline" size={11} color="#FEF2F2" />
                    <Text style={styles.exposedStampText}>
                      {privacyZoneEnabled ? 'PUBLIC MAP (250m TRIMMED)' : 'PUBLIC MAP (EXACT ENDPOINTS)'}
                    </Text>
                  </View>
                </View>
              )}

              {/* Public Tags Summary */}
              <View style={styles.tagPills}>
                <View style={styles.tagPill}>
                  <Text style={styles.tagPillText}>{distLabel}</Text>
                </View>
                <View style={styles.tagPill}>
                  <Text style={styles.tagPillText}>{fmtDuration(data.durationSeconds)}</Text>
                </View>
                {!!data.elevationGain && data.elevationGain > 0 && (
                  <View style={styles.tagPill}>
                    <Text style={styles.tagPillText}>D+ {Math.round(data.elevationGain)}m</Text>
                  </View>
                )}
                {data.terrain && (
                  <View style={styles.tagPill}>
                    <Text style={styles.tagPillText}>
                      {TERRAIN_CATALOG[data.terrain]?.label ?? data.terrain}
                    </Text>
                  </View>
                )}
                {!!data.calories && data.calories > 0 && (
                  <View style={styles.tagPill}>
                    <Text style={styles.tagPillText}>{Math.round(data.calories)} kcal</Text>
                  </View>
                )}
                {exposingMap && previewGeohash && (
                  <View style={[styles.tagPill, styles.tagPillDanger]}>
                    <Text style={styles.tagPillDangerText}>geohash: {previewGeohash}</Text>
                  </View>
                )}
              </View>
            </View>

            {/* Quick inline switch to strip or include map right before signing */}
            {hasRoute && (
              <View style={styles.toggleRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.toggleTitle}>Share GPS Map Publicly</Text>
                  <Text style={styles.toggleSub}>
                    {includeRouteMap
                      ? 'Turn OFF to strip map & publish distance/stats only'
                      : 'Currently stripped — your route stays encrypted locally only'}
                  </Text>
                </View>
                <ThemedSwitch
                  value={includeRouteMap}
                  onValueChange={onToggleRouteMap}
                  disabled={isPublishing}
                />
              </View>
            )}

            {/* Home/Finish Anti-Doxxing Privacy Zone Toggle (ON by default when sharing map) */}
            {hasRoute && includeRouteMap && (
              <View style={styles.toggleRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.toggleTitle}>Home Privacy Zone (Trim 250m)</Text>
                  <Text style={styles.toggleSub}>
                    {privacyZoneEnabled
                      ? 'Hides first & last 250m + coarsens coords (~11m) & geohash (~5km)'
                      : 'OFF — publishes exact start/finish address coordinates!'}
                  </Text>
                </View>
                <ThemedSwitch
                  value={privacyZoneEnabled}
                  onValueChange={onTogglePrivacyZone}
                  disabled={isPublishing}
                />
              </View>
            )}

            {/* Action Buttons */}
            <TouchableOpacity
              onPress={onConfirmPublish}
              disabled={isPublishing}
              activeOpacity={0.85}
              style={styles.confirmBtnWrap}
            >
              <LinearGradient
                colors={exposingMap ? ['#DC2626', '#B91C1C'] : ['#A855F7', '#8B5CF6', '#6D28D9']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.confirmBtn}
              >
                {isPublishing ? (
                  <>
                    <ActivityIndicator size="small" color="#FFFFFF" />
                    <Text style={styles.confirmBtnText}>Waiting for External Signer...</Text>
                  </>
                ) : (
                  <>
                    <Ionicons
                      name={exposingMap ? 'warning-outline' : 'paper-plane'}
                      size={18}
                      color="#FFFFFF"
                    />
                    <Text style={styles.confirmBtnText}>
                      {exposingMap
                        ? 'I Understand — Publish WITH Map'
                        : 'Confirm & Sign (Stats Only)'}
                    </Text>
                  </>
                )}
              </LinearGradient>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={onCancel}
              disabled={isPublishing}
              activeOpacity={0.8}
            >
              <Text style={styles.cancelBtnText}>Cancel — Do Not Publish</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(4, 3, 8, 0.88)',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 24,
  },
  dialog: {
    backgroundColor: theme.colors.cardBackground,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.4)',
    maxHeight: '90%',
    padding: 18,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: theme.colors.textBright,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollBody: {
    gap: 12,
  },
  dangerBanner: {
    backgroundColor: 'rgba(220, 38, 38, 0.16)',
    borderWidth: 1.5,
    borderColor: 'rgba(248, 113, 113, 0.65)',
    borderRadius: 14,
    padding: 12,
    gap: 6,
  },
  dangerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dangerTitle: {
    fontSize: 12,
    fontWeight: '900',
    color: '#FCA5A5',
    letterSpacing: 0.7,
  },
  dangerText: {
    fontSize: 12,
    color: '#FECACA',
    lineHeight: 17,
  },
  safeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(34, 197, 94, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(74, 222, 128, 0.4)',
    borderRadius: 14,
    padding: 12,
  },
  safeText: {
    flex: 1,
    fontSize: 12,
    color: '#BBF7D0',
    lineHeight: 17,
  },
  postCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    padding: 13,
    gap: 10,
  },
  postCardWarning: {
    borderColor: 'rgba(239, 68, 68, 0.55)',
  },
  postCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  kindBadge: {
    backgroundColor: 'rgba(139, 92, 246, 0.18)',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  kindBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: theme.colors.violetBright,
    letterSpacing: 0.5,
  },
  sportTag: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.textMuted,
  },
  postBody: {
    fontSize: 14,
    color: theme.colors.textBright,
    lineHeight: 20,
  },
  mapPreviewWrap: {
    position: 'relative',
    borderRadius: 14,
    overflow: 'hidden',
  },
  exposedStamp: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(185, 28, 28, 0.92)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  exposedStampText: {
    fontSize: 9,
    fontWeight: '900',
    color: '#FEF2F2',
    letterSpacing: 0.5,
  },
  tagPills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  tagPill: {
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  tagPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.textSecondary,
  },
  tagPillDanger: {
    backgroundColor: 'rgba(220, 38, 38, 0.18)',
    borderColor: 'rgba(248, 113, 113, 0.5)',
  },
  tagPillDangerText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#FCA5A5',
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  toggleTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.textBright,
  },
  toggleSub: {
    fontSize: 11,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  confirmBtnWrap: {
    borderRadius: 14,
    overflow: 'hidden',
    marginTop: 2,
  },
  confirmBtn: {
    height: 50,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  confirmBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  cancelBtn: {
    height: 44,
    borderRadius: 12,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.textSecondary,
  },
});

export default NostrPublishPreviewModal;
