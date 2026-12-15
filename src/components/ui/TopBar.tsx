/**
 * TopBar — Kratos obsidian brand header.
 * Left: Workout History pill button
 * Center: Kratos Spartan-Violet crest + wordmark (+ SpellboundOS watch indicator)
 * Right: Settings pill button
 */

import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, Image, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { theme } from '../../styles/theme';
import { spellboundNotificationService } from '../../services/native/SpellboundNotificationService';

const HIT_SLOP = { top: 10, bottom: 10, left: 10, right: 10 };

export const TopBar: React.FC = () => {
  const navigation = useNavigation<any>();
  const [watchReady, setWatchReady] = useState(false);

  useEffect(() => {
    let mounted = true;
    spellboundNotificationService
      .isSpellboundFitInstalled()
      .then((installed) => {
        if (mounted) setWatchReady(installed);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const handleHistoryPress = useCallback(async () => {
    const npub = (await AsyncStorage.getItem('@runstr:npub')) ?? '';
    navigation.navigate('WorkoutHistory', { userId: npub, pubkey: npub });
  }, [navigation]);

  const handleMenuPress = useCallback(() => {
    navigation.navigate('Settings');
  }, [navigation]);

  return (
    <View style={styles.bar}>
      <TouchableOpacity
        style={styles.iconPill}
        onPress={handleHistoryPress}
        hitSlop={HIT_SLOP}
        activeOpacity={0.75}
        accessibilityRole="button"
        accessibilityLabel="Workout history"
      >
        <Ionicons name="time-outline" size={20} color={theme.colors.text} />
      </TouchableOpacity>

      <View style={styles.brandCenter}>
        <Image
          source={require('../../../assets/images/splash-icon.png')}
          style={styles.crestIcon}
          resizeMode="contain"
        />
        <Text style={styles.brandWordmark}>KRATOS</Text>
        {watchReady && (
          <View style={styles.watchBadge}>
            <View style={styles.watchDot} />
            <Ionicons name="watch-outline" size={12} color={theme.colors.violetBright} />
          </View>
        )}
      </View>

      <TouchableOpacity
        style={styles.iconPill}
        onPress={handleMenuPress}
        hitSlop={HIT_SLOP}
        activeOpacity={0.75}
        accessibilityRole="button"
        accessibilityLabel="Settings"
      >
        <Ionicons name="options-outline" size={20} color={theme.colors.text} />
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(139, 92, 246, 0.14)',
    zIndex: 10,
  },
  iconPill: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  crestIcon: {
    width: 28,
    height: 28,
  },
  brandWordmark: {
    fontSize: 16,
    fontWeight: '800',
    color: theme.colors.textBright,
    letterSpacing: 4,
  },
  watchBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: theme.colors.violetMuted,
    borderWidth: 1,
    borderColor: 'rgba(168, 85, 247, 0.35)',
  },
  watchDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: theme.colors.success,
  },
});

export default TopBar;
