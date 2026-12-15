/**
 * TrackerControls - Elevated tactile dock during active workout
 * Supports Pause/Resume, optional Manual Lap, and Stop.
 */

import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { theme } from '../../styles/theme';

interface TrackerControlsProps {
  isPaused: boolean;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onLap?: () => void;
}

export const TrackerControls: React.FC<TrackerControlsProps> = ({
  isPaused,
  onPause,
  onResume,
  onStop,
  onLap,
}) => (
  <View style={styles.fixedControlsWrapper}>
    <View style={styles.controlsContainer}>
      {onLap && (
        <View style={styles.btnCol}>
          <TouchableOpacity
            style={styles.lapButton}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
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
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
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
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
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
        <TouchableOpacity
          style={styles.stopButton}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
            onStop();
          }}
          activeOpacity={0.75}
          accessibilityLabel="Finish workout"
          accessibilityRole="button"
        >
          <Ionicons name="stop" size={26} color="#FCA5A5" />
        </TouchableOpacity>
        <Text style={[styles.btnLabel, { color: '#FCA5A5' }]}>FINISH</Text>
      </View>
    </View>
  </View>
);

const styles = StyleSheet.create({
  fixedControlsWrapper: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingBottom: 24,
    paddingTop: 16,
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
  stopButton: {
    backgroundColor: 'rgba(239, 68, 68, 0.14)',
    borderRadius: 30,
    width: 60,
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(239, 68, 68, 0.5)',
  },
});
