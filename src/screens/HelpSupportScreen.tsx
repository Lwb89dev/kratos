/**
 * HelpSupportScreen - FAQ and help documentation
 * Short FAQ for the four basics: sign in, track, history, agent sharing
 */

import React, { useState } from 'react';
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

interface HelpSectionProps {
  title: string;
  content: string;
  isExpanded: boolean;
  onToggle: () => void;
}

const HelpSection: React.FC<HelpSectionProps> = ({
  title,
  content,
  isExpanded,
  onToggle,
}) => (
  <Card style={styles.sectionCard}>
    <TouchableOpacity onPress={onToggle} style={styles.sectionHeader}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <Ionicons
        name={isExpanded ? 'chevron-up' : 'chevron-down'}
        size={20}
        color={theme.colors.textMuted}
      />
    </TouchableOpacity>
    {isExpanded && (
      <View style={styles.sectionContent}>
        <Text style={styles.contentText}>{content}</Text>
      </View>
    )}
  </Card>
);

export const HelpSupportScreen: React.FC<{ navigation: any }> = ({
  navigation,
}) => {
  const [expandedSections, setExpandedSections] = useState<Set<string>>(
    new Set()
  );

  const toggleSection = (sectionId: string) => {
    const newExpanded = new Set(expandedSections);
    if (newExpanded.has(sectionId)) {
      newExpanded.delete(sectionId);
    } else {
      newExpanded.add(sectionId);
    }
    setExpandedSections(newExpanded);
  };

  const helpSections = [
    {
      id: 'getting-started',
      title: 'Getting started (Amber & Bunker)',
      content: `Kratos never holds your private key (nsec). Sign in using Amber (NIP-55 on Android) or pair a remote NIP-46 Bunker (bunker:// URI over public wss:// relays).

Your workouts, routes, and settings are all stored encrypted on-device with AndroidKeyStore AES-256-GCM.`,
    },
    {
      id: 'tracking',
      title: 'Tracking & 2D GPS map',
      content: `Open Train and wait a few seconds while Kratos warms up AOSP GNSS satellites. Pick your discipline, then press and hold Start.

During the workout, Kratos records your 2D route, distance, pace/speed, elevation D+/D-, altitude, and splits. Every session is saved encrypted on-device with AndroidKeyStore AES-256-GCM.`,
    },
    {
      id: 'publishing',
      title: 'Pre-publish preview & route privacy',
      content: `Nothing is auto-published without your consent, and GPS route map sharing defaults to OFF.

Before every Nostr broadcast, Kratos opens a Public Post Preview. If you opt in to share the route map (kind 33301), the preview renders the actual 2D map with an explicit location/doxxing warning so you always know before signing.`,
    },
    {
      id: 'watch',
      title: 'SpellboundOS watch controls',
      content: `Pair with SpellboundFit to mirror live workout controls (Pause, Resume, Lap, Stop, Note) and split milestones directly onto SpellboundOS.

You can test the two-way link anytime in Settings > Fitness Tracking > Ping Watch.`,
    },
    {
      id: 'backup',
      title: 'Encrypted backup & restore',
      content: `Kratos can store a NIP-44 encrypted backup of your workout history on Nostr relays. Only your key can decrypt it.

On a new phone, sign in with the same key or restore from Settings > Data & Backup.`,
    },
    {
      id: 'troubleshooting',
      title: 'Troubleshooting',
      content: `GPS takes long to lock: step outdoors with a clear sky view and tap the GNSS pill on the Train screen to refresh AOSP assistance.

A workout did not publish: open History and tap Publish to Nostr on that session.`,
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
        <Text style={styles.introText}>
          How Kratos works
        </Text>

        {helpSections.map((section) => (
          <HelpSection
            key={section.id}
            title={section.title}
            content={section.content}
            isExpanded={expandedSections.has(section.id)}
            onToggle={() => toggleSection(section.id)}
          />
        ))}

        <Text style={styles.footerText}>
          Found a bug? Report it at github.com/Lwb89dev/kratos
        </Text>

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
  introText: {
    fontSize: 14,
    color: theme.colors.textSecondary,
    marginBottom: 20,
    textAlign: 'center',
  },
  sectionCard: {
    marginBottom: 12,
    padding: 0,
    overflow: 'hidden',
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: theme.typography.weights.semiBold,
    color: theme.colors.text,
    flex: 1,
  },
  sectionContent: {
    paddingHorizontal: 16,
    paddingBottom: 16,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  contentText: {
    fontSize: 14,
    color: theme.colors.textSecondary,
    lineHeight: 20,
  },
  footerText: {
    fontSize: 13,
    color: theme.colors.textMuted,
    marginTop: 20,
    textAlign: 'center',
  },
  bottomPadding: {
    height: 40,
  },
});
