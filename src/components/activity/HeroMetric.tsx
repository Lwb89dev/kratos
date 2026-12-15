/**
 * HeroMetric - High-contrast outdoor-glanceable live metric HUD
 */

import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { theme } from '../../styles/theme';

interface HeroMetricProps {
  primaryValue: string;
  primaryUnit: string;
  secondaryValue?: string;
  secondaryLabel?: string;
}

export const HeroMetric: React.FC<HeroMetricProps> = ({
  primaryValue,
  primaryUnit,
  secondaryValue,
  secondaryLabel,
}) => {
  return (
    <View style={styles.container}>
      <View style={styles.primaryRow}>
        <Text style={styles.primaryValue}>{primaryValue}</Text>
        <Text style={styles.primaryUnit}>{primaryUnit.toUpperCase()}</Text>
      </View>

      {secondaryValue && (
        <View style={styles.timerPill}>
          <Text style={styles.secondaryValue}>{secondaryValue}</Text>
          {secondaryLabel ? (
            <Text style={styles.secondaryLabel}>{secondaryLabel}</Text>
          ) : null}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    paddingVertical: 20,
  },
  primaryRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    gap: 8,
  },
  primaryValue: {
    fontSize: 74,
    fontWeight: '800',
    color: theme.colors.textBright,
    lineHeight: 82,
    letterSpacing: -2.5,
    fontVariant: ['tabular-nums'],
  },
  primaryUnit: {
    fontSize: 20,
    fontWeight: '700',
    color: theme.colors.violetBright,
    letterSpacing: 1.5,
  },
  timerPill: {
    marginTop: 12,
    paddingHorizontal: 22,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: 'rgba(139, 92, 246, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(168, 85, 247, 0.35)',
    alignItems: 'center',
  },
  secondaryValue: {
    fontSize: 30,
    fontWeight: '700',
    color: theme.colors.text,
    letterSpacing: 1,
    fontVariant: ['tabular-nums'],
  },
  secondaryLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: theme.colors.textMuted,
    marginTop: 2,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
});
