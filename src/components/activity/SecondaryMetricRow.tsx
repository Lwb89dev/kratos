/**
 * SecondaryMetricRow - Sculpted basalt metric tiles for live workout HUD
 */

import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../../styles/theme';

export interface SecondaryMetric {
  value: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}

interface SecondaryMetricRowProps {
  metrics: SecondaryMetric[];
}

export const SecondaryMetricRow: React.FC<SecondaryMetricRowProps> = ({
  metrics,
}) => {
  return (
    <View style={styles.container}>
      {metrics.map((metric) => (
        <View key={metric.label} style={styles.metricCard}>
          <View style={styles.iconCircle}>
            <Ionicons name={metric.icon} size={16} color={theme.colors.violetBright} />
          </View>
          <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit>
            {metric.value}
          </Text>
          <Text style={styles.label}>{metric.label}</Text>
        </View>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 16,
    gap: 10,
    marginBottom: 16,
  },
  metricCard: {
    flexGrow: 1,
    flexBasis: '44%',
    backgroundColor: theme.colors.card,
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  iconCircle: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: theme.colors.violetMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  value: {
    fontSize: 21,
    fontWeight: '800',
    color: theme.colors.textBright,
    marginBottom: 3,
    fontVariant: ['tabular-nums'],
  },
  label: {
    fontSize: 10,
    fontWeight: '700',
    color: theme.colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 1.1,
  },
});
