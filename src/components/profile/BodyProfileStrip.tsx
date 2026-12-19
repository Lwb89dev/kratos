/**
 * BodyProfileStrip - Compact on-device biometric profile card for ProfileScreen.
 * Hidden during active workout recording; opens BodyProfileScreen on tap.
 */

import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';

import { theme } from '../../styles/theme';
import { localBodyProfileService } from '../../services/profile/LocalBodyProfileService';
import type { BodyProfileIndices } from '../../utils/bodyProfileMetrics';

interface BodyProfileStripProps {
  onPress: () => void;
}

export const BodyProfileStrip: React.FC<BodyProfileStripProps> = ({ onPress }) => {
  const [indices, setIndices] = useState<BodyProfileIndices | null>(
    localBodyProfileService.getCachedIndices()
  );

  useFocusEffect(
    useCallback(() => {
      let active = true;
      localBodyProfileService.load().then(() => {
        if (active) setIndices(localBodyProfileService.getCachedIndices());
      });
      const unsub = localBodyProfileService.subscribe((_p, next) => {
        if (active) setIndices(next);
      });
      return () => {
        active = false;
        unsub();
      };
    }, [])
  );

  return (
    <TouchableOpacity style={styles.card} onPress={onPress} activeOpacity={0.82}>
      <View style={styles.iconWrap}>
        <Ionicons name="body-outline" size={18} color={theme.colors.violetBright} />
      </View>
      <View style={styles.textWrap}>
        <View style={styles.titleRow}>
          <Text style={styles.title}>Body Profile</Text>
          <View style={styles.badge}>
            <Ionicons name="lock-closed" size={9} color={theme.colors.success} />
            <Text style={styles.badgeText}>DEVICE ONLY</Text>
          </View>
        </View>
        {indices ? (
          <Text style={styles.subtitle} numberOfLines={1}>
            BMI {indices.bmi.toFixed(1)} ({indices.bmiCategoryLabel}) · BMR {indices.bmrKcal} kcal · HRmax {indices.hrMaxTanaka}
          </Text>
        ) : (
          <Text style={styles.subtitle} numberOfLines={1}>
            Set weight, height, age &amp; sex for BMI &amp; accurate calories
          </Text>
        )}
      </View>
      <Ionicons name="chevron-forward" size={18} color={theme.colors.textMuted} />
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: theme.colors.violetMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textWrap: { flex: 1 },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 2,
  },
  title: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.textBright,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: 'rgba(34, 197, 94, 0.12)',
  },
  badgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: theme.colors.success,
    letterSpacing: 0.5,
  },
  subtitle: {
    fontSize: 11,
    color: theme.colors.textSecondary,
  },
});

export default BodyProfileStrip;
