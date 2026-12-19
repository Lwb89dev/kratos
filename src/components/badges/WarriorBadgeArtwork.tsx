/**
 * WarriorBadgeArtwork — Renders a Warrior Badge medallion.
 * Uses the bundled 512x512 illustration when present, or a sculpted obsidian/metal
 * heraldic shield emblem when an artwork slot is pending.
 */

import React from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { theme } from '../../styles/theme';
import type { WarriorBadgeDefinition } from '../../config/warriorBadges';
import { getWarriorBadgeAsset } from '../../config/warriorBadgeAssets';

interface WarriorBadgeArtworkProps {
  badge: WarriorBadgeDefinition;
  size?: number;
  unlocked?: boolean;
  showTierPip?: boolean;
}

const ROMAN_TIERS: Record<number, string> = {
  1: 'I',
  2: 'II',
  3: 'III',
  4: 'IV',
  5: 'V',
};

export const WarriorBadgeArtwork: React.FC<WarriorBadgeArtworkProps> = ({
  badge,
  size = 76,
  unlocked = true,
  showTierPip = false,
}) => {
  const asset = getWarriorBadgeAsset(badge.id);
  const borderColor = unlocked ? badge.tierBorderColor : theme.colors.border;
  const radius = Math.round(size * 0.22);

  return (
    <View
      style={[
        styles.frame,
        {
          width: size,
          height: size,
          borderRadius: radius,
          borderColor,
          opacity: unlocked ? 1 : 0.42,
        },
      ]}
    >
      {asset ? (
        <Image
          source={asset}
          style={[styles.image, { borderRadius: Math.max(4, radius - 2) }]}
          resizeMode="cover"
        />
      ) : (
        <LinearGradient
          colors={[
            unlocked ? `${badge.tierBorderColor}33` : '#171523',
            '#0B0A12',
            unlocked ? `${badge.accentColor}26` : '#07060B',
          ]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.fallback, { borderRadius: Math.max(4, radius - 2) }]}
        >
          <View
            style={[
              styles.innerRing,
              {
                width: Math.round(size * 0.74),
                height: Math.round(size * 0.74),
                borderRadius: Math.round(size * 0.37),
                borderColor: unlocked ? `${badge.tierBorderColor}AA` : theme.colors.borderStrong,
              },
            ]}
          >
            <Ionicons
              name={badge.icon as keyof typeof Ionicons.glyphMap}
              size={Math.round(size * 0.36)}
              color={unlocked ? badge.accentColor : theme.colors.textMuted}
            />
          </View>
          <View
            style={[
              styles.romanBadge,
              { borderColor: unlocked ? badge.tierBorderColor : theme.colors.border },
            ]}
          >
            <Text style={[styles.romanText, { color: unlocked ? badge.tierBorderColor : theme.colors.textMuted }]}>
              {ROMAN_TIERS[badge.tier] ?? badge.tier}
            </Text>
          </View>
        </LinearGradient>
      )}

      {!unlocked && (
        <View style={styles.lockOverlay}>
          <View style={styles.lockChip}>
            <Ionicons name="lock-closed" size={Math.max(12, Math.round(size * 0.19))} color={theme.colors.textSecondary} />
          </View>
        </View>
      )}

      {unlocked && showTierPip && (
        <View style={[styles.tierPip, { backgroundColor: badge.tierBorderColor }]}>
          <Text style={styles.tierPipText}>{ROMAN_TIERS[badge.tier] ?? badge.tier}</Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  frame: {
    backgroundColor: '#07060B',
    borderWidth: 1.5,
    padding: 2,
    overflow: 'hidden',
    position: 'relative',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  fallback: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  innerRing: {
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(7, 6, 11, 0.75)',
  },
  romanBadge: {
    position: 'absolute',
    bottom: 4,
    right: 4,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 6,
    backgroundColor: 'rgba(7, 6, 11, 0.92)',
    borderWidth: 1,
  },
  romanText: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  lockOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(7, 6, 11, 0.35)',
  },
  lockChip: {
    padding: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(17, 16, 26, 0.9)',
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
  },
  tierPip: {
    position: 'absolute',
    bottom: 3,
    right: 3,
    minWidth: 18,
    height: 16,
    paddingHorizontal: 4,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tierPipText: {
    fontSize: 9,
    fontWeight: '900',
    color: '#07060B',
  },
});
