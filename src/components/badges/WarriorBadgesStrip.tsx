/**
 * WarriorBadgesStrip — Compact trophy bar for ProfileScreen (hidden during active recording).
 * Shows unlocked count, top forged badge medallions, and opens WarriorBadgesScreen on tap.
 */

import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../../styles/theme';
import { WARRIOR_BADGES, WARRIOR_BADGE_BY_ID, type WarriorBadgeDefinition } from '../../config/warriorBadges';
import { WarriorBadgeStorageService } from '../../services/badges/WarriorBadgeStorageService';
import { WarriorBadgeArtwork } from './WarriorBadgeArtwork';

interface WarriorBadgesStripProps {
  onPress: () => void;
}

export const WarriorBadgesStrip: React.FC<WarriorBadgesStripProps> = ({ onPress }) => {
  const [unlockedCount, setUnlockedCount] = useState(0);
  const [featured, setFeatured] = useState<WarriorBadgeDefinition[]>([]);

  useFocusEffect(
    useCallback(() => {
      let mounted = true;
      WarriorBadgeStorageService.syncWithLocalWorkouts()
        .then((res) => {
          if (!mounted) return;
          setUnlockedCount(res.unlocks.length);
          const defs = res.unlocks
            .map((u) => WARRIOR_BADGE_BY_ID[u.badgeId])
            .filter((b): b is WarriorBadgeDefinition => Boolean(b))
            .sort((a, b) => b.tier - a.tier)
            .slice(0, 4);
          setFeatured(defs);
        })
        .catch(() => {});
      return () => {
        mounted = false;
      };
    }, [])
  );

  return (
    <TouchableOpacity
      style={styles.container}
      onPress={onPress}
      activeOpacity={0.82}
      accessibilityRole="button"
      accessibilityLabel="Open Warrior Badges"
    >
      <View style={styles.left}>
        <View style={styles.titleRow}>
          <Ionicons name="shield-half" size={14} color={theme.colors.gold} />
          <Text style={styles.title}>WARRIOR BADGES</Text>
        </View>
        <Text style={styles.subtitle}>
          {unlockedCount > 0
            ? `${unlockedCount} / ${WARRIOR_BADGES.length} forged`
            : 'Complete GPS workouts to forge badges'}
        </Text>
      </View>

      <View style={styles.right}>
        {featured.length > 0 ? (
          <View style={styles.medalsRow}>
            {featured.map((badge) => (
              <WarriorBadgeArtwork key={badge.id} badge={badge} size={34} unlocked={true} />
            ))}
          </View>
        ) : (
          <View style={styles.emptyPill}>
            <Text style={styles.emptyPillText}>0 / {WARRIOR_BADGES.length}</Text>
          </View>
        )}
        <Ionicons name="chevron-forward" size={16} color={theme.colors.textMuted} />
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.24)',
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 10,
    gap: 10,
  },
  left: {
    flex: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  title: {
    fontSize: 11,
    fontWeight: '800',
    color: theme.colors.textBright,
    letterSpacing: 1.1,
  },
  subtitle: {
    fontSize: 11,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  medalsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  emptyPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  emptyPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.textMuted,
  },
});
