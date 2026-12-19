/**
 * PrivacyPolicyScreen - Privacy policy and data handling information
 * What RUNSTR keeps on the phone, what it publishes, what it never collects
 */

import React from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../styles/theme';
import { Card } from '../components/ui/Card';

interface PolicySectionProps {
  title: string;
  content: string;
}

const PolicySection: React.FC<PolicySectionProps> = ({ title, content }) => (
  <Card style={styles.sectionCard}>
    <Text style={styles.sectionTitle}>{title}</Text>
    <Text style={styles.sectionContent}>{content}</Text>
  </Card>
);

export const PrivacyPolicyScreen: React.FC<{ navigation: any }> = ({
  navigation,
}) => {
  const lastUpdated = 'December 2026';
  const version = '2.0';

  const policySections = [
    {
      title: '1. Zero-plaintext encrypted storage',
      content: `• Everything stored on this phone — workouts, GPS routes, crash-recovery checkpoints, preferences, caches, and NIP-46 pairing metadata — is encrypted at rest with hardware-backed AndroidKeyStore AES-256-GCM (owner-only 0600/0700 permissions, cloud & device-to-device backups disabled, FLAG_SECURE screen privacy).

• Zero nsec inside Kratos: Kratos NEVER accepts, generates, or stores your Nostr private key. Signing runs exclusively via Amber (NIP-55, package-pinned) or a remote NIP-46 Bunker.`,
    },
    {
      title: '2. Pre-publish preview & anti-doxxing',
      content: `• Nothing is ever published automatically. Before every Nostr publish, Kratos shows a full public post preview.

• Route Map sharing (kind 33301) is OFF by default. If you toggle it ON, the preview renders your exact 2D map with an explicit location/doxxing warning before signing so you never accidentally reveal your home or workplace.

• Shared a map by mistake? "Request route map removal" (post-run summary or long-press in History) overwrites the map (kind 33301) with an empty version, sends a NIP-09 deletion request for the map and the old run note, and reposts the run without location.

• This is a request, not a guarantee. Nostr cannot delete an event from every relay and app. Relays that follow the addressable-event rule replace the map with the empty version; a deletion request only asks. A relay that ignores both keeps serving the old map, and any app or indexer that already fetched it keeps its copy. Turn route sharing on only for routes you are comfortable staying public.`,
    },
    {
      title: '3. Encrypted Nostr backup',
      content: `Optional backup encrypts your workout history to your own Nostr key (NIP-44) so only your key can decrypt and restore it on a new phone. GPS routes are left out of the backup unless you published that run's map; those routes stay only on this phone.`,
    },
    {
      title: '4. Zero Google & zero central servers',
      content: `Kratos has no backend server, no Google Play Services, no Firebase, no analytics, and no ads.

The app talks directly to public Nostr relays and OpenStreetMap raster tiles (recolored locally on-device into dark mode, or completely disabled in Offline Stealth Grid mode) for 2D map rendering.`,
    },
    {
      title: '5. SpellboundOS & SpellboundFit',
      content: `Kratos exchanges workout controls and summaries locally through standard Android notifications and offline-first JSON imports. Nothing imported from your watch is published to Nostr without your explicit action.`,
    },
    {
      title: '6. Location & AOSP GNSS',
      content: `Kratos reads hardware GPS directly via Android AOSP LocationManager while preparing or tracking a workout. Recorded routes stay encrypted in your local vault unless you explicitly opt in to share the route map on Nostr.`,
    },
    {
      title: '7. Deleting your account',
      content: `Settings > Delete Account disconnects your Amber / Bunker session and permanently wipes this account's encrypted local vault from this phone. Events already published to Nostr stay on relays.`,
    },
    {
      title: '8. Open source & contact',
      content: `Kratos is open source under the MIT License (forked from RUNSTR, incorporating AOSP GNSS & crypto patterns from Roadstr). Source & issues: github.com/Lwb89dev/kratos`,
    },
  ];

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backButton}
        >
          <Ionicons name="arrow-back" size={24} color={theme.colors.text} />
        </TouchableOpacity>
        <View style={styles.headerSpacer} />
        <View style={styles.backButton} />
      </View>

      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        {/* Header Info */}
        <Card style={styles.headerCard}>
          <Text style={styles.headerCardTitle}>Kratos Privacy Policy</Text>
          <Text style={styles.headerCardSubtitle}>
            Version {version} • Last Updated: {lastUpdated}
          </Text>
          <Text style={styles.headerCardText}>
            This explains what Kratos encrypts locally on your phone, what you
            can opt in to publish to Nostr, and what it never collects.
          </Text>
        </Card>

        {/* Policy Sections */}
        {policySections.map((section, index) => (
          <PolicySection
            key={index}
            title={section.title}
            content={section.content}
          />
        ))}


        <View style={styles.bottomPadding} />
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  backButton: {
    width: 40,
    height: 40,
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: theme.typography.weights.bold,
    color: theme.colors.text,
  },
  headerSpacer: {
    flex: 1,
  },
  content: {
    flex: 1,
    padding: 20,
  },
  headerCard: {
    marginBottom: 20,
    padding: 20,
  },
  headerCardTitle: {
    fontSize: 24,
    fontWeight: theme.typography.weights.bold,
    color: theme.colors.text,
    marginBottom: 8,
  },
  headerCardSubtitle: {
    fontSize: 12,
    color: theme.colors.textMuted,
    marginBottom: 16,
  },
  headerCardText: {
    fontSize: 14,
    color: theme.colors.textSecondary,
    lineHeight: 20,
  },
  sectionCard: {
    marginBottom: 16,
    padding: 20,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: theme.typography.weights.semiBold,
    color: theme.colors.text,
    marginBottom: 12,
  },
  sectionContent: {
    fontSize: 14,
    color: theme.colors.textSecondary,
    lineHeight: 20,
  },
  bottomPadding: {
    height: 40,
  },
});
