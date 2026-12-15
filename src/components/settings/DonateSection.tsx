/**
 * DonateSection - Lightning Network Donation Tile (matching Roadstr's lightning: flow)
 *
 * Tapping tries to open the installed Lightning wallet via `lightning:lwb89@blink.sv`,
 * falling back cleanly to copying the Lightning address to the clipboard.
 */

import React from 'react';
import { View, Text, TouchableOpacity, Linking, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import Toast from 'react-native-toast-message';
import { theme } from '../../styles/theme';

export const KRATOS_LIGHTNING_ADDRESS = 'lwb89@blink.sv';

export const DonateSection: React.FC = () => {
  const handleCopyAddress = async () => {
    await Clipboard.setStringAsync(KRATOS_LIGHTNING_ADDRESS);
    Toast.show({
      type: 'success',
      text1: '⚡ Lightning Address Copied',
      text2: KRATOS_LIGHTNING_ADDRESS,
      position: 'bottom',
      visibilityTime: 2800,
    });
  };

  const handleDonateLightning = async () => {
    const uri = `lightning:${KRATOS_LIGHTNING_ADDRESS}`;
    try {
      await Linking.openURL(uri);
    } catch {
      // No Lightning wallet registered for lightning: scheme — fall back to clipboard
      await handleCopyAddress();
    }
  };

  return (
    <View style={styles.section}>
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={handleDonateLightning}
        onLongPress={handleCopyAddress}
        style={styles.cardWrap}
      >
        <LinearGradient
          colors={['rgba(168, 85, 247, 0.22)', 'rgba(245, 158, 11, 0.14)', 'rgba(18, 15, 29, 0.96)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.card}
        >
          <View style={styles.boltBadge}>
            <Text style={styles.boltEmoji}>⚡</Text>
          </View>

          <View style={styles.textCol}>
            <Text style={styles.title}>⚡ Donate via Lightning</Text>
            <Text style={styles.subtitle}>Support Kratos • {KRATOS_LIGHTNING_ADDRESS}</Text>
          </View>

          <TouchableOpacity
            style={styles.copyBtn}
            onPress={handleCopyAddress}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            activeOpacity={0.75}
            accessibilityLabel="Copy Lightning address"
          >
            <Ionicons name="copy-outline" size={16} color={theme.colors.violetBright} />
          </TouchableOpacity>

          <Ionicons name="open-outline" size={16} color="#FBBF24" style={styles.openIcon} />
        </LinearGradient>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  section: {
    marginBottom: 16,
  },
  cardWrap: {
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(168, 85, 247, 0.45)',
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 12,
  },
  boltBadge: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(245, 158, 11, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(251, 191, 36, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  boltEmoji: {
    fontSize: 18,
  },
  textCol: {
    flex: 1,
  },
  title: {
    fontSize: 15,
    fontWeight: '800',
    color: theme.colors.textBright,
    letterSpacing: 0.2,
  },
  subtitle: {
    fontSize: 12,
    color: theme.colors.textSecondary,
    marginTop: 2,
  },
  copyBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: 'rgba(139, 92, 246, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  openIcon: {
    marginLeft: -2,
  },
});

export default DonateSection;
