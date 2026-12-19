/**
 * FitnessTrackingSection - Fitness tracking & SpellboundOS integration settings
 * Pure AOSP Android — zero Apple Health / Health Connect / Google Play Services.
 */

import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { ThemedSwitch } from '../ui/ThemedSwitch';
import { Card } from '../ui/Card';
import { SettingsAccordion } from '../ui/SettingsAccordion';
import { SettingItem } from './SettingItem';
import { settingsStyles as styles } from '../../screens/settingsStyles';
import { GPSPermissionsDiagnostics } from '../permissions/GPSPermissionsDiagnostics';
import type { TTSSettings } from '../../services/activity/TTSPreferencesService';
import type { CompanionWatchStatus } from '../../services/native/SpellboundWatchLinkService';
import { useTranslation } from 'react-i18next';
import { theme } from '../../styles/theme';

interface FitnessTrackingSectionProps {
  ttsSettings: TTSSettings;
  onTTSSettingChange: <K extends keyof TTSSettings>(key: K, value: TTSSettings[K]) => void;
  isMetric: boolean;
  onSetUnitSystem: (system: 'metric' | 'imperial') => void;
  // SpellboundOS / SpellboundFit
  spellboundFitInstalled: boolean;
  spellboundWatchAlertsEnabled: boolean;
  spellboundWatchStreamEnabled: boolean;
  watchLinkStatus: CompanionWatchStatus;
  spellboundImportedCount: number;
  onSpellboundWatchAlertsToggle: (enabled: boolean) => void;
  onSpellboundWatchStreamToggle: (enabled: boolean) => void;
  onConnectSpellboundWatch: () => void;
  onOpenSpellboundCompanion: () => void;
  onRefreshWatchLinkStatus: () => void;
  onOpenBodyProfile: () => void;
  onPingSpellboundWatch: () => void;
  onImportSpellboundFromClipboard: () => void;
}

export const FitnessTrackingSection: React.FC<FitnessTrackingSectionProps> = ({
  ttsSettings,
  onTTSSettingChange,
  isMetric,
  onSetUnitSystem,
  spellboundFitInstalled,
  spellboundWatchAlertsEnabled,
  spellboundWatchStreamEnabled,
  watchLinkStatus,
  spellboundImportedCount,
  onSpellboundWatchAlertsToggle,
  onSpellboundWatchStreamToggle,
  onConnectSpellboundWatch,
  onOpenSpellboundCompanion,
  onRefreshWatchLinkStatus,
  onOpenBodyProfile,
  onPingSpellboundWatch,
  onImportSpellboundFromClipboard,
}) => {
  const { t } = useTranslation('settings');

  const watchStatusSubtitle = (() => {
    if (!spellboundFitInstalled) {
      return 'SpellboundFit Companion not installed (dev.spellboundfit)';
    }
    if (!watchLinkStatus.bridgeAvailable) {
      return 'SpellboundFit detected — update companion for direct watch app telemetry';
    }
    if (!watchLinkStatus.paired) {
      return 'Companion ready — no watch paired yet';
    }
    if (watchLinkStatus.connected) {
      const parts = [`Connected (BLE v${watchLinkStatus.protocolVersion || 2})`];
      if (watchLinkStatus.watchBattery >= 0) parts.push(`${watchLinkStatus.watchBattery}% bat`);
      if (watchLinkStatus.watchHeartRate > 0) parts.push(`${watchLinkStatus.watchHeartRate} bpm`);
      if (watchLinkStatus.watchAppActive) parts.push('Kratos watch app open');
      return parts.join(' • ');
    }
    return `Paired — watch ${watchLinkStatus.state || 'disconnected'}`;
  })();

  return (
    <View style={styles.section}>
      <SettingsAccordion title={t('fitnessTracking')} defaultExpanded={false}>
        <Card style={styles.accordionCard}>
          {/* Pure AOSP GPS Permissions Diagnostics */}
          <GPSPermissionsDiagnostics />

          {/* Private Local-Only Body Profile */}
          <View style={styles.voiceSubsection}>
            <Text style={styles.subsectionTitle}>Private Body Profile (On-Device Only)</Text>
            <SettingItem
              title="Weight, Height, Age & Sex"
              subtitle="Calculates BMI, BMR, TDEE, HR zones & personalized calories locally. Never sent to Nostr."
              rightElement={
                <TouchableOpacity
                  onPress={onOpenBodyProfile}
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 7,
                    borderRadius: 10,
                    backgroundColor: theme.colors.violetMuted,
                    borderWidth: 1,
                    borderColor: theme.colors.violetCore,
                  }}
                >
                  <Text style={{ color: theme.colors.violetBright, fontWeight: '700', fontSize: 12 }}>
                    Configure
                  </Text>
                </TouchableOpacity>
              }
            />
          </View>

          {/* SpellboundOS / SpellboundFit Integration */}
          <View style={styles.voiceSubsection}>
            <Text style={styles.subsectionTitle}>SpellboundOS Watch Link (via SpellboundFit)</Text>
            <SettingItem
              title="Watch Connection Status"
              subtitle={watchStatusSubtitle}
              rightElement={
                <TouchableOpacity
                  onPress={onRefreshWatchLinkStatus}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 6,
                    borderRadius: 8,
                    backgroundColor: theme.colors.surface,
                    borderWidth: 1,
                    borderColor: theme.colors.borderStrong,
                  }}
                >
                  <Text style={{ color: theme.colors.textSecondary, fontWeight: '700', fontSize: 11 }}>
                    Refresh
                  </Text>
                </TouchableOpacity>
              }
            />
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
              <TouchableOpacity
                onPress={onConnectSpellboundWatch}
                style={{
                  flex: 1,
                  paddingVertical: 9,
                  borderRadius: 10,
                  backgroundColor: watchLinkStatus.connected
                    ? 'rgba(34, 197, 94, 0.16)'
                    : theme.colors.violetCore,
                  borderWidth: 1,
                  borderColor: watchLinkStatus.connected
                    ? theme.colors.success
                    : theme.colors.violetBright,
                  alignItems: 'center',
                }}
              >
                <Text
                  style={{
                    color: watchLinkStatus.connected ? theme.colors.success : '#FFFFFF',
                    fontWeight: '700',
                    fontSize: 12,
                  }}
                >
                  {watchLinkStatus.connected ? 'Watch Connected' : 'Connect Watch'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={onOpenSpellboundCompanion}
                style={{
                  flex: 1,
                  paddingVertical: 9,
                  borderRadius: 10,
                  backgroundColor: theme.colors.surface,
                  borderWidth: 1,
                  borderColor: theme.colors.borderStrong,
                  alignItems: 'center',
                }}
              >
                <Text style={{ color: theme.colors.text, fontWeight: '700', fontSize: 12 }}>
                  {watchLinkStatus.paired ? 'Open Companion' : 'Pair in Companion'}
                </Text>
              </TouchableOpacity>
            </View>
            <SettingItem
              title="Live Kratos / RUNSTR Watch App Stream"
              subtitle="Stream average speed, distance, calories & wrist controls directly to the SpellboundOS watch app"
              rightElement={
                <ThemedSwitch
                  value={spellboundWatchStreamEnabled}
                  onValueChange={onSpellboundWatchStreamToggle}
                />
              }
            />
            <SettingItem
              title="Two-Way Watch Controls & Alerts"
              subtitle="Mirror live Pause/Resume/Lap/Stop/Note controls, splits, and summaries to SpellboundOS"
              rightElement={
                <ThemedSwitch
                  value={spellboundWatchAlertsEnabled}
                  onValueChange={onSpellboundWatchAlertsToggle}
                />
              }
            />
            <SettingItem
              title="Test Watch Link"
              subtitle="Send an interactive Confirm / Quick Reply card to SpellboundOS via SpellboundFit"
              rightElement={
                <TouchableOpacity
                  onPress={onPingSpellboundWatch}
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 7,
                    borderRadius: 10,
                    backgroundColor: theme.colors.violetMuted,
                    borderWidth: 1,
                    borderColor: theme.colors.violetCore,
                  }}
                >
                  <Text style={{ color: theme.colors.violetBright, fontWeight: '700', fontSize: 12 }}>
                    Ping Watch
                  </Text>
                </TouchableOpacity>
              }
            />
            <SettingItem
              title="Import SpellboundOS Workout"
              subtitle={`Paste spellbound.runstr.workout.v1 or local 1301 draft JSON from clipboard (${spellboundImportedCount} imported)`}
              rightElement={
                <TouchableOpacity
                  onPress={onImportSpellboundFromClipboard}
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 7,
                    borderRadius: 10,
                    backgroundColor: theme.colors.accent,
                  }}
                >
                  <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 12 }}>
                    Import
                  </Text>
                </TouchableOpacity>
              }
            />
          </View>

          {/* Voice Announcements Subsection */}
          <View style={styles.voiceSubsection}>
            <Text style={styles.subsectionTitle}>Voice Announcements</Text>

            <SettingItem
              title="Enable Voice Announcements"
              subtitle="Hear workout stats read aloud via AOSP TTS"
              rightElement={
                <ThemedSwitch
                  value={ttsSettings.enabled}
                  onValueChange={(value) => onTTSSettingChange('enabled', value)}
                />
              }
            />

            <SettingItem
              title="Workout Summary"
              subtitle="Announce stats when a workout finishes"
              rightElement={
                <ThemedSwitch
                  value={ttsSettings.announceOnSummary}
                  onValueChange={(value) => onTTSSettingChange('announceOnSummary', value)}
                  disabled={!ttsSettings.enabled}
                />
              }
            />

            <SettingItem
              title="Live Split Announcements"
              subtitle={
                isMetric
                  ? 'Announce each split milestone as you move'
                  : 'Announce each mile split as you move'
              }
              rightElement={
                <ThemedSwitch
                  value={ttsSettings.announceLiveSplits}
                  onValueChange={(value) => onTTSSettingChange('announceLiveSplits', value)}
                  disabled={!ttsSettings.enabled}
                />
              }
            />
          </View>

          {/* Distance Units Subsection */}
          <View style={styles.voiceSubsection}>
            <Text style={styles.subsectionTitle}>Distance Units</Text>

            <SettingItem
              title="Distance Units"
              subtitle={isMetric ? 'Kilometers (km)' : 'Miles (mi)'}
              rightElement={
                <View style={styles.unitToggleRow}>
                  <Text style={[styles.unitLabel, isMetric && styles.unitLabelActive]}>km</Text>
                  <ThemedSwitch
                    value={!isMetric}
                    onValueChange={(v) => onSetUnitSystem(v ? 'imperial' : 'metric')}
                  />
                  <Text style={[styles.unitLabel, !isMetric && styles.unitLabelActive]}>mi</Text>
                </View>
              }
            />
          </View>
        </Card>
      </SettingsAccordion>
    </View>
  );
};
