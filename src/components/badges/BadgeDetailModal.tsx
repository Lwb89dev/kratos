/**
 * BadgeDetailModal — Full inspection, progress & privacy-first Nostr sharing for a Warrior Badge
 *
 * Security & privacy UX:
 * - Zero automatic Nostr publishing.
 * - Mandatory pre-publish preview for `kind: 1` milestone notes confirming ZERO GPS coordinates.
 * - Official NIP-58 (`kind: 10008` profile badge) only enabled when `KRATOS_BADGE_ISSUER_PUBKEY`
 *   is configured, preserving all existing badges from other apps.
 * - Honest GPS fair-play disclosure matching Roadstr's transparency standard.
 */

import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Toast from 'react-native-toast-message';
import { theme } from '../../styles/theme';
import { MOVEMENT_ACTIVITIES } from '../../config/activities';
import {
  getBadgeDescription,
  type WarriorBadgeDefinition,
} from '../../config/warriorBadges';
import type { PersistedBadgeUnlock } from '../../services/badges/WarriorBadgeEngine';
import { buildMilestoneShareNote1 } from '../../services/badges/Nip58BadgeProtocol';
import { KratosNip58Service } from '../../services/badges/KratosNip58Service';
import { WarriorBadgeArtwork } from './WarriorBadgeArtwork';

interface BadgeDetailModalProps {
  visible: boolean;
  badge: WarriorBadgeDefinition | null;
  unlock?: PersistedBadgeUnlock;
  currentSportMeters: number;
  unitSystem: 'metric' | 'imperial';
  languageCode?: string;
  onClose: () => void;
  onNostrUpdated?: () => void;
}

export const BadgeDetailModal: React.FC<BadgeDetailModalProps> = ({
  visible,
  badge,
  unlock,
  currentSportMeters,
  unitSystem,
  languageCode = 'en',
  onClose,
  onNostrUpdated,
}) => {
  const [showNotePreview, setShowNotePreview] = useState(false);
  const [busyAction, setBusyAction] = useState<'nip58' | 'note' | null>(null);

  useEffect(() => {
    setShowNotePreview(false);
    setBusyAction(null);
  }, [badge?.id, visible]);

  if (!badge) return null;

  const unlocked = Boolean(unlock);
  const issuerConfigured = KratosNip58Service.isOfficialIssuerConfigured();

  const formatDist = (meters: number) =>
    unitSystem === 'imperial'
      ? `${(meters * 0.000621371).toFixed(1)} mi`
      : `${(meters / 1000).toFixed(1)} km`;

  const sportLabel =
    badge.sport === 'pantheon'
      ? 'Multi-Sport Pantheon'
      : MOVEMENT_ACTIVITIES[badge.sport].label;

  const progressPct = Math.min(
    100,
    Math.round((currentSportMeters / Math.max(1, badge.thresholdMeters)) * 100)
  );

  const notePreviewDraft = buildMilestoneShareNote1({
    badge,
    validatedMeters: Math.max(currentSportMeters, badge.thresholdMeters),
    unitSystem,
  });

  const handleNip58ProfileAdd = async () => {
    if (busyAction) return;
    setBusyAction('nip58');
    const result = await KratosNip58Service.addBadgeToNostrProfile(badge.id);
    setBusyAction(null);

    if (result.status === 'success') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      Toast.show({
        type: 'success',
        text1: 'Badge added to Nostr profile',
        text2: 'Updated kind 10008 while preserving your existing badges.',
        position: 'bottom',
      });
      onNostrUpdated?.();
    } else if (result.status === 'no_award_found') {
      Toast.show({
        type: 'info',
        text1: 'No verified kind 8 award yet',
        text2: 'Publish your kind 1301 workouts so the issuer can mint your official NIP-58 award.',
        position: 'bottom',
      });
    } else if (result.status === 'no_signer') {
      Toast.show({
        type: 'error',
        text1: 'External signer required',
        text2: 'Connect Amber (NIP-55) or Bunker (NIP-46) to sign.',
        position: 'bottom',
      });
    } else if (result.status === 'relay_unreachable') {
      Toast.show({
        type: 'error',
        text1: 'Relays unreachable',
        text2: 'Aborted safely to protect your existing Nostr profile badges.',
        position: 'bottom',
      });
    } else if (result.status === 'rate_limited') {
      Toast.show({
        type: 'info',
        text1: 'Rate limit active',
        text2: 'Please wait a moment before publishing again.',
        position: 'bottom',
      });
    } else if (result.status === 'failed') {
      Toast.show({
        type: 'error',
        text1: 'NIP-58 update failed',
        text2: result.message,
        position: 'bottom',
      });
    }
  };

  const handlePublishNote = async () => {
    if (busyAction) return;
    setBusyAction('note');
    const result = await KratosNip58Service.publishMilestoneNote(
      badge,
      Math.max(currentSportMeters, badge.thresholdMeters),
      unitSystem
    );
    setBusyAction(null);

    if (result.status === 'success') {
      setShowNotePreview(false);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      Toast.show({
        type: 'success',
        text1: 'Milestone shared on Nostr',
        text2: 'Published kind 1 note with zero GPS location data.',
        position: 'bottom',
      });
      onNostrUpdated?.();
    } else if (result.status === 'no_signer') {
      Toast.show({
        type: 'error',
        text1: 'External signer required',
        text2: 'Connect Amber (NIP-55) or Bunker (NIP-46) to sign.',
        position: 'bottom',
      });
    } else if (result.status === 'rate_limited') {
      Toast.show({
        type: 'info',
        text1: 'Please wait before sharing again',
        position: 'bottom',
      });
    } else {
      Toast.show({
        type: 'error',
        text1: 'Share failed',
        text2: result.status === 'failed' ? result.message : 'Check your relay connection.',
        position: 'bottom',
      });
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={[styles.tierPill, { borderColor: `${badge.tierBorderColor}88` }]}>
              <Text style={[styles.tierPillText, { color: badge.tierBorderColor }]}>
                {badge.tierLabel.toUpperCase()}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Ionicons name="close" size={20} color={theme.colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
            <View style={styles.artWrap}>
              <WarriorBadgeArtwork badge={badge} size={184} unlocked={unlocked} />
            </View>

            <Text style={styles.title}>{badge.name}</Text>
            <Text style={styles.sportMeta}>
              {sportLabel} • Target {formatDist(badge.thresholdMeters)}
            </Text>
            <Text style={styles.description}>{getBadgeDescription(badge, languageCode)}</Text>

            {unlocked && unlock ? (
              <View style={styles.unlockedPill}>
                <Ionicons name="shield-checkmark" size={16} color={theme.colors.success} />
                <Text style={styles.unlockedText}>
                  Unlocked {new Date(unlock.unlockedAt).toLocaleDateString()}
                </Text>
              </View>
            ) : (
              <View style={styles.progressBox}>
                <View style={styles.progressRow}>
                  <Text style={styles.progressLabel}>Progress</Text>
                  <Text style={styles.progressValue}>
                    {formatDist(currentSportMeters)} / {formatDist(badge.thresholdMeters)} ({progressPct}%)
                  </Text>
                </View>
                <View style={styles.progressTrack}>
                  <View
                    style={[
                      styles.progressFill,
                      { width: `${progressPct}%`, backgroundColor: badge.accentColor },
                    ]}
                  />
                </View>
              </View>
            )}

            <View style={styles.nip58MetaBox}>
              <Text style={styles.metaHeading}>NIP-58 IDENTIFIER</Text>
              <Text style={styles.metaMono}>{badge.id}</Text>
              <Text style={styles.honestyText}>
                Counts verified GPS, SpellboundOS & RUNSTR/Kratos kind 1301 workouts (manual entries excluded). GPS distance is device-measured evidence, not a cryptographic anti-cheat oracle.
              </Text>
            </View>

            {unlocked && (
              <View style={styles.actionsBox}>
                {/* NIP-58 Official Profile Badge Action */}
                <TouchableOpacity
                  style={[
                    styles.actionBtn,
                    styles.nip58Btn,
                    (!issuerConfigured || busyAction !== null) && styles.disabledBtn,
                  ]}
                  disabled={!issuerConfigured || busyAction !== null}
                  onPress={handleNip58ProfileAdd}
                  activeOpacity={0.8}
                >
                  {busyAction === 'nip58' ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Ionicons
                      name={unlock?.shownOnNostrProfile ? 'checkmark-circle' : 'ribbon-outline'}
                      size={18}
                      color={issuerConfigured ? '#FFFFFF' : theme.colors.textMuted}
                    />
                  )}
                  <View style={styles.actionTextCol}>
                    <Text
                      style={[
                        styles.actionTitle,
                        !issuerConfigured && { color: theme.colors.textMuted },
                      ]}
                    >
                      {unlock?.shownOnNostrProfile
                        ? 'Shown on Nostr Profile (NIP-58)'
                        : issuerConfigured
                        ? 'Show on Nostr Profile (NIP-58)'
                        : 'Official NIP-58 Issuer Not Configured'}
                    </Text>
                    <Text style={styles.actionSub}>
                      {issuerConfigured
                        ? 'Verifies signed kind 30009 + kind 8 award and merges kind 10008 safely.'
                        : 'Saved securely in your encrypted local vault until an external Kratos issuer pubkey is enabled.'}
                    </Text>
                  </View>
                </TouchableOpacity>

                {/* Opt-In Privacy-Clean Kind 1 Milestone Share */}
                {!showNotePreview ? (
                  <TouchableOpacity
                    style={[styles.actionBtn, styles.shareBtn]}
                    disabled={busyAction !== null}
                    onPress={() => setShowNotePreview(true)}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="share-social-outline" size={18} color={theme.colors.violetBright} />
                    <View style={styles.actionTextCol}>
                      <Text style={styles.actionTitle}>
                        {unlock?.sharedAsNoteEventId ? 'Share Again on Nostr (kind 1)' : 'Share Milestone on Nostr (kind 1)'}
                      </Text>
                      <Text style={styles.actionSub}>
                        Preview exact text first — zero GPS coordinates or routes included.
                      </Text>
                    </View>
                  </TouchableOpacity>
                ) : (
                  <View style={styles.previewCard}>
                    <View style={styles.previewHeader}>
                      <Ionicons name="eye-outline" size={15} color={theme.colors.violetBright} />
                      <Text style={styles.previewTitle}>PRE-PUBLISH PREVIEW (KIND 1 • ZERO GPS)</Text>
                    </View>
                    <Text style={styles.previewText}>{notePreviewDraft.content}</Text>
                    <View style={styles.previewButtons}>
                      <TouchableOpacity
                        style={styles.cancelPreviewBtn}
                        onPress={() => setShowNotePreview(false)}
                        disabled={busyAction !== null}
                      >
                        <Text style={styles.cancelPreviewText}>Cancel</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.confirmPreviewBtn}
                        onPress={handlePublishNote}
                        disabled={busyAction !== null}
                      >
                        {busyAction === 'note' ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <Text style={styles.confirmPreviewText}>Sign & Publish</Text>
                        )}
                      </TouchableOpacity>
                    </View>
                  </View>
                )}
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: theme.colors.modalOverlay,
    justifyContent: 'center',
    padding: 18,
  },
  sheet: {
    backgroundColor: theme.colors.cardBackground,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    maxHeight: '88%',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 10,
  },
  tierPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    backgroundColor: theme.colors.surface,
  },
  tierPillText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.1,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    paddingHorizontal: 18,
    paddingBottom: 22,
    alignItems: 'center',
  },
  artWrap: {
    marginVertical: 10,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: theme.colors.textBright,
    textAlign: 'center',
    marginTop: 6,
  },
  sportMeta: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.violetBright,
    marginTop: 3,
  },
  description: {
    fontSize: 14,
    color: theme.colors.textSecondary,
    textAlign: 'center',
    marginTop: 10,
    lineHeight: 20,
  },
  unlockedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 14,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(34, 197, 94, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(34, 197, 94, 0.4)',
  },
  unlockedText: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.success,
  },
  progressBox: {
    width: '100%',
    marginTop: 14,
    padding: 12,
    borderRadius: 14,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  progressRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  progressLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.textMuted,
  },
  progressValue: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.text,
  },
  progressTrack: {
    height: 8,
    borderRadius: 999,
    backgroundColor: '#07060B',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  nip58MetaBox: {
    width: '100%',
    marginTop: 14,
    padding: 12,
    borderRadius: 14,
    backgroundColor: '#0D0C14',
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  metaHeading: {
    fontSize: 10,
    fontWeight: '800',
    color: theme.colors.textMuted,
    letterSpacing: 1,
  },
  metaMono: {
    fontSize: 12,
    color: theme.colors.textSecondary,
    marginTop: 3,
    fontFamily: 'monospace',
  },
  honestyText: {
    fontSize: 11,
    color: theme.colors.textMuted,
    marginTop: 8,
    lineHeight: 16,
  },
  actionsBox: {
    width: '100%',
    marginTop: 14,
    gap: 10,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 13,
    borderRadius: 14,
    borderWidth: 1,
  },
  nip58Btn: {
    backgroundColor: theme.colors.violetDeep,
    borderColor: theme.colors.violetCore,
  },
  shareBtn: {
    backgroundColor: theme.colors.surface,
    borderColor: 'rgba(139, 92, 246, 0.45)',
  },
  disabledBtn: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.border,
    opacity: 0.72,
  },
  actionTextCol: {
    flex: 1,
  },
  actionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  actionSub: {
    fontSize: 11,
    color: theme.colors.textSecondary,
    marginTop: 2,
    lineHeight: 15,
  },
  previewCard: {
    padding: 13,
    borderRadius: 14,
    backgroundColor: '#0B0A12',
    borderWidth: 1,
    borderColor: theme.colors.violetCore,
  },
  previewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  previewTitle: {
    fontSize: 10,
    fontWeight: '800',
    color: theme.colors.violetBright,
    letterSpacing: 0.8,
  },
  previewText: {
    fontSize: 12,
    color: theme.colors.text,
    lineHeight: 18,
  },
  previewButtons: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
  },
  cancelPreviewBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    alignItems: 'center',
  },
  cancelPreviewText: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.textSecondary,
  },
  confirmPreviewBtn: {
    flex: 1.4,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: theme.colors.violetCore,
    alignItems: 'center',
  },
  confirmPreviewText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FFFFFF',
  },
});
