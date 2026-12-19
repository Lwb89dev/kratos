/**
 * BadgeUnlockModal — Celebrates newly forged Warrior Badge(s) right after saving a workout.
 */

import React from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../../styles/theme';
import type { WarriorBadgeDefinition } from '../../config/warriorBadges';
import { WarriorBadgeArtwork } from './WarriorBadgeArtwork';

interface BadgeUnlockModalProps {
  visible: boolean;
  badges: WarriorBadgeDefinition[];
  onClose: () => void;
  onViewVault?: () => void;
}

export const BadgeUnlockModal: React.FC<BadgeUnlockModalProps> = ({
  visible,
  badges,
  onClose,
  onViewVault,
}) => {
  if (!visible || badges.length === 0) return null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.eyebrow}>
            <Ionicons name="flame" size={14} color={theme.colors.gold} />
            <Text style={styles.eyebrowText}>
              {badges.length > 1 ? `${badges.length} WARRIOR BADGES FORGED` : 'WARRIOR BADGE FORGED'}
            </Text>
          </View>

          <ScrollView
            horizontal={badges.length > 1}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.badgesRow}
          >
            {badges.map((badge) => (
              <View key={badge.id} style={styles.badgeItem}>
                <WarriorBadgeArtwork badge={badge} size={136} unlocked={true} />
                <Text style={[styles.tierLabel, { color: badge.tierBorderColor }]}>
                  {badge.tierLabel}
                </Text>
                <Text style={styles.badgeName}>{badge.name}</Text>
                <Text style={styles.badgeDesc}>{badge.descriptionEn}</Text>
              </View>
            ))}
          </ScrollView>

          <View style={styles.actions}>
            {onViewVault && (
              <TouchableOpacity style={styles.vaultBtn} onPress={onViewVault} activeOpacity={0.8}>
                <Ionicons name="shield-outline" size={16} color={theme.colors.violetBright} />
                <Text style={styles.vaultBtnText}>Open Vault</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={styles.continueBtn} onPress={onClose} activeOpacity={0.85}>
              <Text style={styles.continueBtnText}>Continue</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(5, 4, 10, 0.92)',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    backgroundColor: theme.colors.cardBackground,
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: theme.colors.violetCore,
    padding: 20,
    alignItems: 'center',
  },
  eyebrow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: theme.colors.goldSoft,
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.4)',
    marginBottom: 14,
  },
  eyebrowText: {
    fontSize: 10,
    fontWeight: '800',
    color: theme.colors.gold,
    letterSpacing: 1.2,
  },
  badgesRow: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18,
    paddingVertical: 6,
  },
  badgeItem: {
    alignItems: 'center',
    width: 240,
  },
  tierLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.9,
    textTransform: 'uppercase',
    marginTop: 12,
  },
  badgeName: {
    fontSize: 20,
    fontWeight: '800',
    color: theme.colors.textBright,
    marginTop: 3,
    textAlign: 'center',
  },
  badgeDesc: {
    fontSize: 13,
    color: theme.colors.textSecondary,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 18,
    width: '100%',
  },
  vaultBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
  },
  vaultBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.violetBright,
  },
  continueBtn: {
    flex: 1.2,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: theme.colors.violetCore,
    alignItems: 'center',
    justifyContent: 'center',
  },
  continueBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF',
  },
});
