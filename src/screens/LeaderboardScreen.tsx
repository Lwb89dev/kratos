/**
 * LeaderboardScreen - Kratos Arena weekly Nostr leaderboard
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { theme } from '../styles/theme';
import { TopBar } from '../components/ui/TopBar';
import { TexturedBackground } from '../components/ui/TexturedBackground';
import { OstrichRefreshScrollView } from '../components/ui/OstrichRefreshScrollView';
import { LeaderboardCard } from '../components/leaderboard/LeaderboardCard';
import {
  NostrLeaderboardService,
  type WeeklyLeaderboard,
} from '../services/leaderboard/NostrLeaderboardService';

export const LeaderboardScreen: React.FC = () => {
  const [board, setBoard] = useState<WeeklyLeaderboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [myNpub, setMyNpub] = useState<string | undefined>();
  const inFlight = useRef(false);

  useEffect(() => {
    AsyncStorage.getItem('@runstr:npub').then((npub) => setMyNpub(npub ?? undefined));
    NostrLeaderboardService.getCached().then((cached) => {
      if (cached) {
        setBoard((current) => current ?? cached);
        setLoading(false);
      }
    });
  }, []);

  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      setBoard(await NostrLeaderboardService.refresh());
    } finally {
      inFlight.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh])
  );

  const onPullToRefresh = useCallback(() => {
    setRefreshing(true);
    refresh();
  }, [refresh]);

  const boards = (board?.boards ?? []).filter((b) => b.entries.length > 0);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <TexturedBackground edges={[]}>
        <TopBar />
        <OstrichRefreshScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          refreshing={refreshing}
          onRefresh={onPullToRefresh}
        >
          <View style={styles.heroHeader}>
            <View style={styles.eyebrowPill}>
              <Ionicons name="flame" size={12} color={theme.colors.gold} />
              <Text style={styles.eyebrowText}>WEEKLY NOSTR ARENA</Text>
            </View>
            <Text style={styles.heading}>Standings</Text>
            <Text style={styles.subheading}>
              Fastest verified kind 1301 runs since Monday across relays
            </Text>
          </View>

          {loading && boards.length === 0 ? (
            <View style={styles.center}>
              <ActivityIndicator size="large" color={theme.colors.accent} />
              <Text style={styles.loadingHint}>Querying Nostr relays...</Text>
            </View>
          ) : boards.length === 0 ? (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIconBadge}>
                <Ionicons name="trophy-outline" size={40} color={theme.colors.violetBright} />
              </View>
              <Text style={styles.emptyTitle}>The Arena awaits</Text>
              <Text style={styles.emptyText}>
                Complete and publish a 5K+ run this week to claim your spot on the Nostr board.
              </Text>
            </View>
          ) : (
            <View style={styles.boards}>
              {boards.map((b) => (
                <LeaderboardCard key={b.key} board={b} currentUserNpub={myNpub} />
              ))}
            </View>
          )}
        </OstrichRefreshScrollView>
      </TexturedBackground>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
  },
  heroHeader: {
    marginBottom: 18,
  },
  eyebrowPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: theme.colors.violetMuted,
    borderWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.35)',
    marginBottom: 8,
  },
  eyebrowText: {
    fontSize: 10,
    fontWeight: '800',
    color: theme.colors.violetBright,
    letterSpacing: 1.4,
  },
  heading: {
    fontSize: 28,
    fontWeight: '800',
    color: theme.colors.textBright,
    letterSpacing: -0.4,
  },
  subheading: {
    fontSize: 13,
    color: theme.colors.textMuted,
    marginTop: 4,
    lineHeight: 18,
  },
  boards: {
    gap: 14,
  },
  center: {
    alignItems: 'center',
    paddingVertical: 64,
    gap: 12,
  },
  loadingHint: {
    fontSize: 13,
    color: theme.colors.textMuted,
  },
  emptyCard: {
    alignItems: 'center',
    backgroundColor: theme.colors.cardBackground,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: 28,
    paddingVertical: 40,
  },
  emptyIconBadge: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: theme.colors.violetMuted,
    borderWidth: 1,
    borderColor: 'rgba(168, 85, 247, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: theme.colors.textBright,
    marginBottom: 8,
  },
  emptyText: {
    fontSize: 14,
    color: theme.colors.textSecondary,
    textAlign: 'center',
    lineHeight: 21,
  },
});

export default LeaderboardScreen;
