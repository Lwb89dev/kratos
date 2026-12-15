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
  spellboundImportedCount: number;
  onSpellboundWatchAlertsToggle: (enabled: boolean) => void;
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
  spellboundImportedCount,
  onSpellboundWatchAlertsToggle,
  onPingSpellboundWatch,
  onImportSpellboundFromClipboard,
}) => {
  const { t } = useTranslation('settings');

  return (
    <View style={styles.section}>
      <SettingsAccordion title={t('fitnessTracking')} defaultExpanded={false}>
        <Card style={styles.accordionCard}>
          {/* Pure AOSP GPS Permissions Diagnostics */}
          <GPSPermissionsDiagnostics />

          {/* SpellboundOS / SpellboundFit Integration */}
          <View style={styles.voiceSubsection}>
            <Text style={styles.subsectionTitle}>SpellboundOS / SpellboundFit</Text>
            <SettingItem
              title="Companion Status"
              subtitle={
                spellboundFitInstalled
                  ? 'SpellboundFit detected (dev.spellboundfit)'
                  : 'SpellboundFit not detected — native AOSP alerts still ready'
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
