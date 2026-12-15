/**
 * PasswordSection - External Signer Identity & Public npub section for SettingsScreen
 * (Zero local nsec storage or private key clipboard exposure)
 */

import React from 'react';
import { View } from 'react-native';
import { theme } from '../../styles/theme';
import { Card } from '../ui/Card';
import { SettingsAccordion } from '../ui/SettingsAccordion';
import { SettingItem } from './SettingItem';
import { Ionicons } from '@expo/vector-icons';
import { settingsStyles as styles } from '../../screens/settingsStyles';

interface PasswordSectionProps {
  signerType: 'amber' | 'bunker' | null;
  hasNpub: boolean;
  onCopyNpub: () => void;
  onCopyAgentPrompt: () => void;
}

const icon = (name: keyof typeof Ionicons.glyphMap, color: string = theme.colors.textMuted) => (
  <View style={styles.securityIcon}>
    <Ionicons name={name} size={20} color={color} />
  </View>
);

export const PasswordSection: React.FC<PasswordSectionProps> = ({
  signerType,
  hasNpub,
  onCopyNpub,
  onCopyAgentPrompt,
}) => (
  <View style={styles.section}>
    <SettingsAccordion title="NOSTR SIGNER & IDENTITY" defaultExpanded={false}>
      <Card style={styles.accordionCard}>
        <SettingItem
          title={
            signerType === 'bunker'
              ? 'Remote Signer (NIP-46 Bunker)'
              : 'External Signer (Amber NIP-55)'
          }
          subtitle="Private key stays isolated outside Kratos. Zero local nsec stored."
          rightElement={icon('shield-checkmark', theme.colors.success)}
        />
        <SettingItem
          title="Copy npub"
          subtitle="Your public Nostr ID"
          onPress={onCopyNpub}
          rightElement={icon('finger-print')}
        />
        {hasNpub && (
          <SettingItem
            title="Share runs with your AI agent"
            subtitle="Copies a prompt with your public npub only (never private keys)"
            onPress={onCopyAgentPrompt}
            rightElement={icon('sparkles-outline')}
          />
        )}
      </Card>
    </SettingsAccordion>
  </View>
);
