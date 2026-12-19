/**
 * WarriorBadgesScreen — Full Kratos Trophy Vault
 *
 * Displays all 41 Warrior Badges (10 outdoor sports x 4 tiers + Pantheon Supreme),
 * per-sport progress bars, monotonic unlock preservation, and opt-in NIP-58 / kind 1 sharing.
 */

import React, { useCallback, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { theme } from '../styles/theme';
import { TexturedBackground } from '../components/ui/TexturedBackground';
import {
  MOVEMENT_ACTIVITY_LIST,
  type MovementActivityType,
} from '../config/activities';
import {
  WARRIOR_BADGES,
  getBadgesForSport,
  type WarriorBadgeDefinition,
} from '../config/warriorBadges';
import { WarriorBadgeStorageService } from '../services/badges/WarriorBadgeStorageService';
import type {
  PersistedBadgeUnlock,
  WarriorBadgeReconcileResult,
} from '../services/badges/WarriorBadgeEngine';
import { WarriorBadgeArtwork } from '../components/badges/WarriorBadgeArtwork';
import { BadgeDetailModal } from '../components/badges/BadgeDetailModal';
import { useUnitPreference } from '../hooks/useUnitPreference';

type SportFilter = 'all' | MovementActivityType;

export const WarriorBadgesScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { i18n } = useTranslation();
  const { isMetric } = useUnitPreference();
  const unitSystem: 'metric' | 'imperial' = isMetric ? 'metric' : 'imperial';

  const [state, setState] = useState<WarriorBadgeReconcileResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedSport, setSelectedSport] = useState<SportFilter>('all');
  const [activeBadge, setActiveBadge] = useState<WarriorBadgeDefinition | null>(null);

  const loadBadges = useCallback(async () => {
    try {
      const reconciled = await WarriorBadgeStorageService.syncWithLocalWorkouts();
      setState(reconciled);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadBadges();
    }, [loadBadges])
  );

  const unlocksById = useMemo(() => {
    const map = new Map<string, PersistedBadgeUnlock>();
    for (const u of state?.unlocks ?? []) {
      map.set(u.badgeId, u);
    }
    return map;
  }, [state]);

  const formatDist = (meters: number) =>
    unitSystem === 'imperial'
      ? `${(meters * 0.000621371).toFixed(1)} mi`
      : `${(meters / 1000).toFixed(1)} km`;

  const visibleSports = useMemo(
    () =>
      selectedSport === 'all'
        ? MOVEMENT_ACTIVITY_LIST
        : MOVEMENT_ACTIVITY_LIST.filter((s) => s.id === selectedSport),
    [selectedSport]
  );

  const activeBadgeMeters = useMemo(() => {
    if (!activeBadge || !state) return 0;
    if (activeBadge.sport === 'pantheon') return state.pantheonProgress.totalValidatedMeters;
    return state.sportProgress[activeBadge.sport]?.validatedMeters ?? 0;
  }, [activeBadge, state]);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <TexturedBackground edges={[]}>
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => navigation.goBack()}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Ionicons name="arrow-back" size={20} color={theme.colors.text} />
          </TouchableOpacity>
          <View style={styles.headerCenter}>
            <Text style={styles.headerTitle}>WARRIOR VAULT</Text>
            <Text style={styles.headerSub}>
              {state ? `${state.unlocks.length} / ${WARRIOR_BADGES.length} Forged` : 'Loading...'}
            </Text>
          </View>
          <View style={styles.headerRightSpacer} />
        </View>

        {loading || !state ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={theme.colors.violetCore} />
          </View>
        ) : (
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            {/* Summary Banner */}
            <View style={styles.summaryCard}>
              <View style={styles.summaryStat}>
                <Text style={styles.summaryNum}>{state.unlocks.length}</Text>
                <Text style={styles.summaryLabel}>BADGES FORGED</Text>
              </View>
              <View style={styles.summaryDivider} />
              <View style={styles.summaryStat}>
                <Text style={styles.summaryNum}>{formatDist(state.totalValidatedMeters)}</Text>
                <Text style={styles.summaryLabel}>VALIDATED TOTAL</Text>
              </View>
              <View style={styles.summaryDivider} />
              <View style={styles.summaryStat}>
                <Text style={styles.summaryNum}>{state.totalEligibleWorkouts}</Text>
                <Text style={styles.summaryLabel}>WORKOUTS</Text>
              </View>
            </View>

            {/* Pantheon Supreme Card */}
            <TouchableOpacity
              style={[
                styles.pantheonCard,
                state.pantheonProgress.unlocked && styles.pantheonCardUnlocked,
              ]}
              onPress={() => setActiveBadge(state.pantheonProgress.definition)}
              activeOpacity={0.85}
            >
              <WarriorBadgeArtwork
                badge={state.pantheonProgress.definition}
                size={68}
                unlocked={state.pantheonProgress.unlocked}
                showTierPip
              />
              <View style={styles.pantheonInfo}>
                <Text style={styles.pantheonEyebrow}>SUPREME OMNI-SPORT TIER V</Text>
                <Text style={styles.pantheonName}>{state.pantheonProgress.definition.name}</Text>
                <Text style={styles.pantheonSub}>
                  {state.pantheonProgress.unlocked
                    ? 'Unlocked — Tap to inspect or share on Nostr'
                    : `${formatDist(state.pantheonProgress.totalValidatedMeters)} / ${formatDist(
                        state.pantheonProgress.definition.thresholdMeters
                      )} • ${state.pantheonProgress.activeSportsCount}/3 sports`}
                </Text>
                <View style={styles.miniTrack}>
                  <View
                    style={[
                      styles.miniFill,
                      {
                        width: `${Math.round(state.pantheonProgress.progressFraction * 100)}%`,
                        backgroundColor: theme.colors.violetBright,
                      },
                    ]}
                  />
                </View>
              </View>
            </TouchableOpacity>

            {/* Sport Filter Chips */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterRow}
            >
              <TouchableOpacity
                style={[styles.filterChip, selectedSport === 'all' && styles.filterChipActive]}
                onPress={() => setSelectedSport('all')}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    selectedSport === 'all' && styles.filterChipTextActive,
                  ]}
                >
                  All Sports (10)
                </Text>
              </TouchableOpacity>
              {MOVEMENT_ACTIVITY_LIST.map((sport) => {
                const active = selectedSport === sport.id;
                const progress = state.sportProgress[sport.id];
                return (
                  <TouchableOpacity
                    key={sport.id}
                    style={[styles.filterChip, active && styles.filterChipActive]}
                    onPress={() => setSelectedSport(sport.id)}
                  >
                    <View style={[styles.sportDot, { backgroundColor: sport.accentColor }]} />
                    <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                      {sport.shortLabel}
                      {progress.unlockedCount > 0 ? ` (${progress.unlockedCount}/4)` : ''}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {/* Per-Sport Progressive Cards */}
            {visibleSports.map((sport) => {
              const progress = state.sportProgress[sport.id];
              const badges = getBadgesForSport(sport.id);

              return (
                <View key={sport.id} style={styles.sportCard}>
                  <View style={styles.sportHeader}>
                    <View style={styles.sportTitleWrap}>
                      <View style={[styles.sportDot, { backgroundColor: sport.accentColor }]} />
                      <Text style={styles.sportTitle}>{sport.label}</Text>
                    </View>
                    <Text style={styles.sportDist}>
                      {formatDist(progress.validatedMeters)}
                    </Text>
                  </View>

                  <View style={styles.sportProgressRow}>
                    <Text style={styles.sportNextLabel}>
                      {progress.nextTarget
                        ? `Next: ${progress.nextTarget.name} (${formatDist(
                            progress.nextTarget.thresholdMeters
                          )})`
                        : 'All 4 Warrior Tiers Forged'}
                    </Text>
                    <Text style={styles.sportTierCount}>
                      {progress.unlockedCount}/{progress.totalTiers}
                    </Text>
                  </View>
                  <View style={styles.miniTrack}>
                    <View
                      style={[
                        styles.miniFill,
                        {
                          width: `${Math.round(progress.progressFraction * 100)}%`,
                          backgroundColor: sport.accentColor,
                        },
                      ]}
                    />
                  </View>

                  <View style={styles.tierGrid}>
                    {badges.map((badge) => {
                      const unlock = unlocksById.get(badge.id);
                      const isUnlocked = Boolean(unlock);
                      return (
                        <TouchableOpacity
                          key={badge.id}
                          style={styles.tierCell}
                          onPress={() => setActiveBadge(badge)}
                          activeOpacity={0.8}
                        >
                          <WarriorBadgeArtwork
                            badge={badge}
                            size={68}
                            unlocked={isUnlocked}
                            showTierPip
                          />
                          <Text
                            style={[
                              styles.tierName,
                              !isUnlocked && { color: theme.colors.textMuted },
                            ]}
                            numberOfLines={1}
                          >
                            {badge.name}
                          </Text>
                          <Text style={styles.tierThreshold}>
                            {Math.round(badge.thresholdMeters / 1000)} km
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              );
            })}
          </ScrollView>
        )}

        <BadgeDetailModal
          visible={Boolean(activeBadge)}
          badge={activeBadge}
          unlock={activeBadge ? unlocksById.get(activeBadge.id) : undefined}
          currentSportMeters={activeBadgeMeters}
          unitSystem={unitSystem}
          languageCode={i18n.language}
          onClose={() => setActiveBadge(null)}
          onNostrUpdated={loadBadges}
        />
      </TexturedBackground>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(139, 92, 246, 0.14)',
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenter: {
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: theme.colors.textBright,
    letterSpacing: 2.2,
  },
  headerSub: {
    fontSize: 11,
    color: theme.colors.violetBright,
    marginTop: 2,
    fontWeight: '600',
  },
  headerRightSpacer: {
    width: 38,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 42,
    gap: 14,
  },
  summaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.cardBackground,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingVertical: 14,
    paddingHorizontal: 10,
  },
  summaryStat: {
    flex: 1,
    alignItems: 'center',
  },
  summaryNum: {
    fontSize: 18,
    fontWeight: '800',
    color: theme.colors.textBright,
  },
  summaryLabel: {
    fontSize: 9,
    fontWeight: '700',
    color: theme.colors.textMuted,
    letterSpacing: 0.9,
    marginTop: 3,
  },
  summaryDivider: {
    width: 1,
    height: 28,
    backgroundColor: theme.colors.border,
  },
  pantheonCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: theme.colors.cardBackground,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.35)',
    padding: 14,
  },
  pantheonCardUnlocked: {
    borderColor: theme.colors.gold,
  },
  pantheonInfo: {
    flex: 1,
  },
  pantheonEyebrow: {
    fontSize: 10,
    fontWeight: '800',
    color: theme.colors.gold,
    letterSpacing: 1.1,
  },
  pantheonName: {
    fontSize: 17,
    fontWeight: '800',
    color: theme.colors.textBright,
    marginTop: 2,
  },
  pantheonSub: {
    fontSize: 11,
    color: theme.colors.textSecondary,
    marginTop: 3,
    marginBottom: 8,
  },
  filterRow: {
    gap: 8,
    paddingVertical: 2,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  filterChipActive: {
    backgroundColor: 'rgba(139, 92, 246, 0.22)',
    borderColor: theme.colors.violetCore,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.textSecondary,
  },
  filterChipTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  sportDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  sportCard: {
    backgroundColor: theme.colors.cardBackground,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 14,
  },
  sportHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sportTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sportTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: theme.colors.textBright,
  },
  sportDist: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.violetBright,
  },
  sportProgressRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
    marginBottom: 6,
  },
  sportNextLabel: {
    fontSize: 11,
    color: theme.colors.textMuted,
  },
  sportTierCount: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.textSecondary,
  },
  miniTrack: {
    height: 6,
    borderRadius: 999,
    backgroundColor: '#07060B',
    overflow: 'hidden',
  },
  miniFill: {
    height: '100%',
    borderRadius: 999,
  },
  tierGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 14,
    gap: 6,
  },
  tierCell: {
    flex: 1,
    alignItems: 'center',
  },
  tierName: {
    fontSize: 10,
    fontWeight: '700',
    color: theme.colors.text,
    marginTop: 6,
    textAlign: 'center',
  },
  tierThreshold: {
    fontSize: 10,
    color: theme.colors.textMuted,
    marginTop: 1,
  },
});
