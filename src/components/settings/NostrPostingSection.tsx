/**
 * NostrPostingSection - "Nostr" settings accordion.
 *
 * Auto-publish each finished run as a kind 1301 note (default on; runs are
 * always saved on this device regardless), and the user's extra relays.
 *
 * Self-contained: reads/writes NostrPostingPreferencesService directly.
 */

import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { ThemedSwitch } from '../ui/ThemedSwitch';
import { Card } from '../ui/Card';
import { SettingsAccordion } from '../ui/SettingsAccordion';
import { SettingItem } from './SettingItem';
import { CustomRelaysCard } from './CustomRelaysCard';
import { settingsStyles as styles } from '../../screens/settingsStyles';
import { NostrPostingPreferencesService } from '../../services/activity/NostrPostingPreferencesService';

export const NostrPostingSection: React.FC = () => {
  // Initial value matches the service default (on) to avoid an off→on flicker
  // while the stored preference loads.
  const [autoPost, setAutoPost] = useState(true);

  useEffect(() => {
    NostrPostingPreferencesService.isAutoPostEnabled().then(setAutoPost);
  }, []);

  const onToggleAutoPost = async (value: boolean) => {
    setAutoPost(value);
    await NostrPostingPreferencesService.setAutoPostEnabled(value);
  };

  return (
    <View style={styles.section}>
      <SettingsAccordion title="NOSTR" defaultExpanded={false}>
        <Card style={styles.accordionCard}>
          <SettingItem
            title="Publish runs to Nostr"
            subtitle="Each finished run becomes a public workout note other Nostr apps can read. Off: runs stay on this device until you publish them from History."
            rightElement={
              <ThemedSwitch value={autoPost} onValueChange={onToggleAutoPost} />
            }
          />
          <CustomRelaysCard />
        </Card>
      </SettingsAccordion>
    </View>
  );
};
