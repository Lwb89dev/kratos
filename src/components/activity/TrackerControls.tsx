/**
 * TrackerControls - Elevated tactile dock during active workout
 * Supports Manual Lap, Pause/Resume, and a Safe Finish & Save button:
 * - Hold 1.2s (with smooth animated SVG ring) to safely stop, save & open Nostr publish summary
 * - Or single-tap to open the Safe Finish confirmation sheet (Save & Publish / Discard / Keep Tracking)
 *   so an accidental bump never loses or aborts an active workout.
 */

import React, { useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Animated,
  Pressable,
} from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { theme } from '../../styles/theme';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const HOLD_FINISH_MS = 1200;
const FINISH_RING_SIZE = 68;
const FINISH_STROKE = 3.5;
const FINISH_RADIUS = (FINISH_RING_SIZE - FINISH_STROKE) / 2;
const FINISH_CIRCUMFERENCE = 2 * Math.PI * FINISH_RADIUS;

interface TrackerControlsProps {
  isPaused: boolean;
  onPause: () => void;
  onResume: () => void;
  /** Called on single tap -> opens Safe Finish confirmation dialog (Save & Nostr / Discard / Cancel). */
  onRequestSafeStop: () => void;
  /** Called after holding 1.2s -> immediately stops safely, saves encrypted locally & opens Nostr summary. */
  onHoldFinishSave: () => void;
  onLap?: () => void;
}

export const TrackerControls: React.FC<TrackerControlsProps> = ({
  isPaused,
  onPause,
  onResume,
  onRequestSafeStop,
  onHoldFinishSave,
  onLap,
}) => {
  const insets = useSafeAreaInsets();
  const holdAnim = useRef(new Animated.Value(0)).current;
  const completedHoldRef = useRef(false);
  const pressStartMsRef = useRef(0);

  const strokeDashoffset = holdAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [FINISH_CIRCUMFERENCE, 0],
  });

  const handleFinishPressIn = () => {
    completedHoldRef.current = false;
    pressStartMsRef.current = Date.now();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    holdAnim.setValue(0);
    Animated.timing(holdAnim, {
      toValue: 1,
      duration: HOLD_FINISH_MS,
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (finished) {
        completedHoldRef.current = true;
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        holdAnim.setValue(0);
        onHoldFinishSave();
      }
    });
  };

  const handleFinishPressOut = () => {
    if (completedHoldRef.current) return;
    holdAnim.stopAnimation();
    Animated.timing(holdAnim, {
      toValue: 0,
      duration: 160,
      useNativeDriver: false,
    }).start();

    const elapsed = Date.now() - pressStartMsRef.current;
    // Quick tap -> open Safe Finish confirmation modal (never stops accidentally)
    if (elapsed > 0 && elapsed < HOLD_FINISH_MS) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      onRequestSafeStop();
    }
  };

  return (
    <View
      style={[
        styles.fixedControlsWrapper,
        { paddingBottom: Math.max(insets.bottom, 16) },
      ]}
    >
      <View style={styles.controlsContainer}>
        {onLap && (
          <View style={styles.btnCol}>
            <TouchableOpacity
              style={styles.lapButton}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                onLap();
              }}
              activeOpacity={0.75}
              accessibilityLabel="Mark lap"
              accessibilityRole="button"
            >
              <Ionicons name="flag-outline" size={24} color={theme.colors.violetBright} />
            </TouchableOpacity>
            <Text style={styles.btnLabel}>LAP</Text>
          </View>
        )}

        <View style={styles.btnCol}>
          {!isPaused ? (
            <TouchableOpacity
              style={styles.pauseButton}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                onPause();
              }}
              activeOpacity={0.75}
              accessibilityLabel="Pause workout"
              accessibilityRole="button"
            >
              <Ionicons name="pause" size={30} color={theme.colors.textBright} />
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={styles.resumeButton}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                onResume();
              }}
              activeOpacity={0.8}
              accessibilityLabel="Resume workout"
              accessibilityRole="button"
            >
              <Ionicons name="play" size={30} color="#FFFFFF" />
            </TouchableOpacity>
          )}
          <Text style={styles.btnLabel}>{isPaused ? 'RESUME' : 'PAUSE'}</Text>
        </View>

        <View style={styles.btnCol}>
          <Pressable
            onPressIn={handleFinishPressIn}
            onPressOut={handleFinishPressOut}
            style={({ pressed }) => [
              styles.finishWrap,
              pressed && styles.finishWrapPressed,
            ]}
            accessibilityLabel="Safe finish and save workout"
            accessibilityRole="button"
          >
            <Svg
              width={FINISH_RING_SIZE}
              height={FINISH_RING_SIZE}
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            >
              <Circle
                cx={FINISH_RING_SIZE / 2}
                cy={FINISH_RING_SIZE / 2}
                r={FINISH_RADIUS}
                stroke="rgba(239, 68, 68, 0.35)"
                strokeWidth={FINISH_STROKE}
                fill="none"
              />
              <AnimatedCircle
                cx={FINISH_RING_SIZE / 2}
                cy={FINISH_RING_SIZE / 2}
                r={FINISH_RADIUS}
                stroke="#F87171"
                strokeWidth={FINISH_STROKE}
                fill="none"
                strokeDasharray={FINISH_CIRCUMFERENCE}
                strokeDashoffset={strokeDashoffset}
                strokeLinecap="round"
                rotation={-90}
                origin={`${FINISH_RING_SIZE / 2}, ${FINISH_RING_SIZE / 2}`}
              />
            </Svg>
            <View style={styles.stopInner}>
              <Ionicons name="stop" size={24} color="#FCA5A5" />
            </View>
          </Pressable>
          <Text style={[styles.btnLabel, { color: '#FCA5A5' }]}>END & SAVE</Text>
        </View>
      </View>
      <Text style={styles.safeHint}>Tap or hold END & SAVE to save locally & publish to Nostr</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  fixedControlsWrapper: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingBottom: 18,
    paddingTop: 14,
    backgroundColor: 'rgba(11, 10, 18, 0.96)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(139, 92, 246, 0.22)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.45,
    shadowRadius: 14,
    elevation: 12,
  },
  controlsContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 28,
  },
  btnCol: {
    alignItems: 'center',
    gap: 6,
  },
  btnLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: theme.colors.textMuted,
    letterSpacing: 1.2,
  },
  lapButton: {
    backgroundColor: theme.colors.surface,
    borderRadius: 28,
    width: 56,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(139, 92, 246, 0.4)',
  },
  pauseButton: {
    backgroundColor: theme.colors.surface,
    borderRadius: 36,
    width: 72,
    height: 72,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: theme.colors.violetCore,
  },
  resumeButton: {
    backgroundColor: theme.colors.violetCore,
    borderRadius: 36,
    width: 72,
    height: 72,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#8B5CF6',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.55,
    shadowRadius: 16,
    elevation: 8,
  },
  finishWrap: {
    width: FINISH_RING_SIZE,
    height: FINISH_RING_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  finishWrapPressed: {
    transform: [{ scale: 0.95 }],
  },
  stopInner: {
    backgroundColor: 'rgba(239, 68, 68, 0.16)',
    borderRadius: 29,
    width: 58,
    height: 58,
    alignItems: 'center',
    justifyContent: 'center',
  },
  safeHint: {
    marginTop: 8,
    fontSize: 10,
    fontWeight: '600',
    color: theme.colors.textMuted,
    textAlign: 'center',
    letterSpacing: 0.3,
  },
});
