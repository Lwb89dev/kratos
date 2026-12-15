/**
 * KratosBrandMark - Crisp Kratos Spartan-Nostr emblem with silky SVG radial glow
 * (zero Android elevation polygon artifact).
 */

import React from 'react';
import { View, Image, Text, StyleSheet } from 'react-native';
import Svg, { Defs, RadialGradient, Stop, Circle } from 'react-native-svg';
import { theme } from '../../styles/theme';

interface KratosBrandMarkProps {
  size?: number;
  showWordmark?: boolean;
  subtitle?: string;
}

export const KratosBrandMark: React.FC<KratosBrandMarkProps> = ({
  size = 112,
  showWordmark = false,
  subtitle,
}) => {
  const glowSize = Math.round(size * 1.45);

  return (
    <View style={styles.container}>
      <View
        style={[
          styles.emblemFrame,
          {
            width: glowSize,
            height: glowSize,
          },
        ]}
      >
        <Svg
          width={glowSize}
          height={glowSize}
          style={StyleSheet.absoluteFill}
        >
          <Defs>
            <RadialGradient id="kratosBrandHalo" cx="50%" cy="50%" r="50%">
              <Stop offset="0%" stopColor="#9333EA" stopOpacity={0.42} />
              <Stop offset="52%" stopColor="#6D28D9" stopOpacity={0.14} />
              <Stop offset="100%" stopColor="#07060B" stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Circle
            cx={glowSize / 2}
            cy={glowSize / 2}
            r={glowSize / 2}
            fill="url(#kratosBrandHalo)"
          />
        </Svg>
        <Image
          source={require('../../../assets/images/splash-icon.png')}
          style={{ width: size, height: size }}
          resizeMode="contain"
        />
      </View>
      {showWordmark && (
        <View style={styles.wordmarkBlock}>
          <Text style={styles.wordmark}>KRATOS</Text>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
  },
  emblemFrame: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  wordmarkBlock: {
    alignItems: 'center',
    marginTop: -6,
  },
  wordmark: {
    fontSize: 32,
    fontWeight: '800',
    color: theme.colors.textBright,
    letterSpacing: 8,
    paddingLeft: 8,
  },
  subtitle: {
    marginTop: 6,
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.textSecondary,
    letterSpacing: 1.4,
    textAlign: 'center',
  },
});

export default KratosBrandMark;
