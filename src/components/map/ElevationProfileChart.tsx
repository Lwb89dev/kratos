/**
 * ElevationProfileChart - Minimalist Nostr Violet altitude sparkline for workout summaries
 */

import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Svg, { Defs, LinearGradient as SvgLinearGradient, Path, Stop } from 'react-native-svg';
import { theme } from '../../styles/theme';

interface ElevationProfileChartProps {
  profile: number[];
  minM?: number;
  maxM?: number;
  gainM?: number;
  lossM?: number;
  isMetric?: boolean;
}

export const ElevationProfileChart: React.FC<ElevationProfileChartProps> = ({
  profile,
  minM,
  maxM,
  gainM,
  lossM,
  isMetric = true,
}) => {
  if (!profile || profile.length < 2) return null;

  const width = 280;
  const height = 56;
  const padY = 6;
  const lo = minM ?? Math.min(...profile);
  const hi = maxM ?? Math.max(...profile);
  const span = Math.max(5, hi - lo);

  const pts = profile.map((alt, i) => {
    const x = (i / (profile.length - 1)) * width;
    const norm = (alt - lo) / span;
    const y = height - padY - norm * (height - padY * 2);
    return { x, y };
  });

  const lineD = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const areaD = `${lineD} L ${width} ${height} L 0 ${height} Z`;

  const fmtAlt = (m?: number) => {
    if (m === undefined) return '--';
    return isMetric ? `${Math.round(m)} m` : `${Math.round(m * 3.28084)} ft`;
  };

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>ALTITUDE PROFILE</Text>
        <Text style={styles.rangeText}>
          {fmtAlt(lo)} – {fmtAlt(hi)}
        </Text>
      </View>

      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
        <Defs>
          <SvgLinearGradient id="elevFill" x1="0%" y1="0%" x2="0%" y2="100%">
            <Stop offset="0%" stopColor="#A855F7" stopOpacity={0.42} />
            <Stop offset="100%" stopColor="#6D28D9" stopOpacity={0.03} />
          </SvgLinearGradient>
        </Defs>
        <Path d={areaD} fill="url(#elevFill)" />
        <Path d={lineD} fill="none" stroke="#C084FC" strokeWidth={2} strokeLinejoin="round" />
      </Svg>

      <View style={styles.footerRow}>
        <Text style={styles.gainText}>D+ {fmtAlt(gainM ?? 0)}</Text>
        <Text style={styles.lossText}>D- {fmtAlt(lossM ?? 0)}</Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 12,
    marginTop: 10,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  title: {
    fontSize: 10,
    fontWeight: '800',
    color: theme.colors.textMuted,
    letterSpacing: 1.4,
  },
  rangeText: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  gainText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#22C55E',
  },
  lossText: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.violetBright,
  },
});

export default ElevationProfileChart;
