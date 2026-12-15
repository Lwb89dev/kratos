/**
 * HoldToStartButton - Kratos Forged Reactor Shield Hero Button
 * Prominent central hold-to-start button with:
 * - Subtle ambient breathing aura
 * - Precision GPS/Spartan compass ring + cardinal ticks
 * - Smooth animated Nostr Violet radial progress sweep on hold
 * - Tactile scale press response & haptic confirmation
 */

import React, { useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Animated,
  PanResponder,
  Platform,
  Dimensions,
} from 'react-native';
import Svg, { Circle, Defs, Line, RadialGradient, LinearGradient as SvgLinearGradient, Stop } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { theme } from '../../styles/theme';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

interface HoldToStartButtonProps {
  label: string;
  onHoldComplete: () => void;
  disabled?: boolean;
  holdDuration?: number; // milliseconds (default 1800)
  size?: 'default' | 'large';
  accentColor?: string;
  iconName?: string;
}

const SCREEN_WIDTH = Dimensions.get('window').width;
const RESPONSIVE_LARGE = Math.min(Math.round(SCREEN_WIDTH * 0.64), 268);

const sizeConfigs = {
  default: {
    svgSize: 170,
    containerSize: 182,
    strokeWidth: 4.5,
    ringInset: 13,
    innerGap: 5,
    iconBadgeSize: 34,
    iconSize: 18,
    iconMarginBottom: 5,
    labelFontSize: 13,
    labelLetterSpacing: 1.0,
    hintFontSize: 8.5,
    hintLetterSpacing: 1.3,
    hintMarginTop: 3,
    labelMaxWidth: 104,
  },
  large: {
    svgSize: RESPONSIVE_LARGE,
    containerSize: RESPONSIVE_LARGE + 24,
    strokeWidth: 7,
    ringInset: 18,
    innerGap: 6,
    iconBadgeSize: 52,
    iconSize: 30,
    iconMarginBottom: 10,
    labelFontSize: 22,
    labelLetterSpacing: 1.8,
    hintFontSize: 11,
    hintLetterSpacing: 2.2,
    hintMarginTop: 6,
    labelMaxWidth: RESPONSIVE_LARGE - 64,
  },
};

export const HoldToStartButton: React.FC<HoldToStartButtonProps> = ({
  label,
  onHoldComplete,
  disabled = false,
  holdDuration = 1600,
  size: sizeVariant = 'default',
  accentColor = theme.colors.violetBright,
  iconName = 'flash',
}) => {
  const progressAnim = useRef(new Animated.Value(0)).current;
  const pressScale = useRef(new Animated.Value(1)).current;
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const holdTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (disabled) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1800,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0,
          duration: 1800,
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [disabled, pulseAnim]);

  const config = sizeConfigs[sizeVariant];
  const svgSize = config.svgSize;
  const strokeWidth = config.strokeWidth;
  const center = svgSize / 2;

  const outerCompassR = svgSize / 2 - 6;
  const radius = outerCompassR - config.ringInset;
  const innerShieldR = radius - strokeWidth - config.innerGap;
  const circumference = 2 * Math.PI * radius;

  const strokeDashoffset = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [circumference, 0],
  });

  const pulseScale = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.97, 1.05],
  });

  const pulseOpacity = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.28, 0.55],
  });

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !disabled,
      onPanResponderGrant: () => {
        startHoldAnimation();
      },
      onPanResponderRelease: () => {
        cancelHoldAnimation();
      },
      onPanResponderTerminate: () => {
        cancelHoldAnimation();
      },
    })
  ).current;

  const startHoldAnimation = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    Animated.spring(pressScale, {
      toValue: 0.95,
      useNativeDriver: true,
      speed: 30,
      bounciness: 4,
    }).start();

    Animated.timing(progressAnim, {
      toValue: 1,
      duration: holdDuration,
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (finished) {
        handleHoldComplete();
      }
    });
  };

  const cancelHoldAnimation = () => {
    progressAnim.stopAnimation();
    Animated.spring(pressScale, {
      toValue: 1,
      useNativeDriver: true,
      speed: 24,
      bounciness: 6,
    }).start();
    Animated.timing(progressAnim, {
      toValue: 0,
      duration: 180,
      useNativeDriver: false,
    }).start();

    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  const handleHoldComplete = () => {
    if (Platform.OS === 'ios') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } else {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    }
    Animated.spring(pressScale, {
      toValue: 1,
      useNativeDriver: true,
    }).start();
    progressAnim.setValue(0);
    onHoldComplete();
  };

  const svgOffset = (config.containerSize - config.svgSize) / 2;

  return (
    <Animated.View
      style={[
        {
          width: config.containerSize,
          height: config.containerSize,
          alignItems: 'center',
          justifyContent: 'center',
          position: 'relative',
          transform: [{ scale: pressScale }],
        },
        disabled && styles.containerDisabled,
      ]}
      {...panResponder.panHandlers}
    >
      {/* Breathing violet outer aura */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.auraRing,
          {
            width: svgSize - 10,
            height: svgSize - 10,
            borderRadius: (svgSize - 10) / 2,
            borderColor: accentColor,
            opacity: pulseOpacity,
            transform: [{ scale: pulseScale }],
          },
        ]}
      />

      {/* Forged SVG Compass & Progress Ring */}
      <View
        pointerEvents="none"
        style={{ position: 'absolute', top: svgOffset, left: svgOffset }}
      >
        <Svg width={svgSize} height={svgSize}>
          <Defs>
            <RadialGradient id="kratosShieldGlow" cx="50%" cy="42%" r="55%">
              <Stop offset="0%" stopColor="#A855F7" stopOpacity={0.34} />
              <Stop offset="55%" stopColor="#6D28D9" stopOpacity={0.18} />
              <Stop offset="100%" stopColor="#0E0B18" stopOpacity={0.96} />
            </RadialGradient>
            <SvgLinearGradient id="kratosProgressGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <Stop offset="0%" stopColor="#E9D5FF" />
              <Stop offset="45%" stopColor="#A855F7" />
              <Stop offset="100%" stopColor="#8B5CF6" />
            </SvgLinearGradient>
          </Defs>

          {/* Outer tactical dashed compass ring */}
          <Circle
            cx={center}
            cy={center}
            r={outerCompassR}
            stroke="rgba(168, 85, 247, 0.25)"
            strokeWidth={1.5}
            strokeDasharray="10 8"
            fill="none"
          />

          {/* Cardinal precision ticks */}
          <Line x1={center} y1={2} x2={center} y2={12} stroke={accentColor} strokeWidth={2.5} strokeLinecap="round" />
          <Line x1={center} y1={svgSize - 12} x2={center} y2={svgSize - 2} stroke="rgba(168,85,247,0.55)" strokeWidth={2.5} strokeLinecap="round" />
          <Line x1={2} y1={center} x2={12} y2={center} stroke="rgba(168,85,247,0.55)" strokeWidth={2.5} strokeLinecap="round" />
          <Line x1={svgSize - 12} y1={center} x2={svgSize - 2} y2={center} stroke="rgba(168,85,247,0.55)" strokeWidth={2.5} strokeLinecap="round" />

          {/* Inner obsidian-violet forged core disc */}
          <Circle
            cx={center}
            cy={center}
            r={innerShieldR}
            fill="url(#kratosShieldGlow)"
            stroke="rgba(168, 85, 247, 0.35)"
            strokeWidth={1.25}
          />

          {/* Progress track */}
          <Circle
            cx={center}
            cy={center}
            r={radius}
            stroke="rgba(139, 92, 246, 0.2)"
            strokeWidth={strokeWidth}
            fill="none"
          />

          {/* Active animated sweep arc */}
          <AnimatedCircle
            cx={center}
            cy={center}
            r={radius}
            stroke="url(#kratosProgressGrad)"
            strokeWidth={strokeWidth}
            fill="none"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            strokeLinecap="round"
            rotation={-90}
            origin={`${center}, ${center}`}
          />
        </Svg>
      </View>

      {/* Center Emblem / Label Stack */}
      <View
        pointerEvents="none"
        style={[styles.labelContainer, { maxWidth: config.labelMaxWidth }]}
      >
        <View
          style={[
            styles.iconBadge,
            {
              width: config.iconBadgeSize,
              height: config.iconBadgeSize,
              borderRadius: config.iconBadgeSize / 2,
              marginBottom: config.iconMarginBottom,
              borderColor: `${accentColor}55`,
            },
          ]}
        >
          <Ionicons name={iconName as any} size={config.iconSize} color={accentColor} />
        </View>
        <Text
          style={[
            styles.label,
            {
              fontSize: config.labelFontSize,
              letterSpacing: config.labelLetterSpacing,
            },
            disabled && styles.labelDisabled,
          ]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.75}
        >
          {label.toUpperCase()}
        </Text>
        <Text
          style={[
            styles.hint,
            {
              fontSize: config.hintFontSize,
              letterSpacing: config.hintLetterSpacing,
              marginTop: config.hintMarginTop,
            },
            disabled && styles.hintDisabled,
          ]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.8}
        >
          HOLD TO ENGAGE
        </Text>
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  containerDisabled: {
    opacity: 0.45,
  },
  auraRing: {
    position: 'absolute',
    borderWidth: 1.5,
    backgroundColor: 'rgba(139, 92, 246, 0.06)',
    shadowColor: '#8B5CF6',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.5,
    shadowRadius: 24,
  },
  labelContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    zIndex: 2,
  },
  iconBadge: {
    backgroundColor: 'rgba(139, 92, 246, 0.16)',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontWeight: '800',
    color: theme.colors.textBright,
    textAlign: 'center',
  },
  labelDisabled: {
    color: theme.colors.textMuted,
  },
  hint: {
    color: theme.colors.violetBright,
    fontWeight: '700',
    textAlign: 'center',
  },
  hintDisabled: {
    color: theme.colors.border,
  },
});
