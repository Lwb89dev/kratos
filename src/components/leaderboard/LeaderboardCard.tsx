/**
 * LeaderboardCard - Kratos Arena weekly standings card with forged podium badges.
 */

import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../../styles/theme';
import { Avatar } from '../ui/Avatar';
import type { LeaderboardEntry, RaceBoard } from '../../services/leaderboard/NostrLeaderboardService';

const INITIAL_DISPLAY = 10;
const MAX_DISPLAY = 25;

interface LeaderboardCardProps {
  board: RaceBoard;
  currentUserNpub?: string;
}

const getRankStyle = (rank: number) => {
  if (rank === 1) return { bg: '#F59E0B', text: '#090710' }; // Gold
  if (rank === 2) return { bg: '#CBD5E1', text: '#090710' }; // Silver
  if (rank === 3) return { bg: '#CD7F32', text: '#090710' }; // Bronze
  return { bg: 'rgba(139, 92, 246, 0.2)', text: theme.colors.violetBright };
};

const Row: React.FC<{ entry: LeaderboardEntry; isYou: boolean }> = ({ entry, isYou }) => {
  const rankColors = getRankStyle(entry.rank);
  return (
    <View style={[styles.runnerRow, isYou && styles.userPositionRow]}>
      <View style={[styles.rankBadge, { backgroundColor: rankColors.bg }]}>
        <Text style={[styles.rankText, { color: rankColors.text }]}>{entry.rank}</Text>
      </View>
      <Avatar name={entry.name} imageUrl={entry.picture} size={30} />
      <Text style={[styles.runnerName, isYou && styles.runnerNameYou]} numberOfLines={1}>
        {entry.name}
      </Text>
      <Text style={styles.runnerTime}>{entry.formattedScore}</Text>
    </View>
  );
};

export const LeaderboardCard: React.FC<LeaderboardCardProps> = ({ board, currentUserNpub }) => {
  const [showAll, setShowAll] = useState(false);
  const { entries } = board;
  const limit = showAll ? MAX_DISPLAY : INITIAL_DISPLAY;
  const shown = entries.slice(0, limit);
  const you = currentUserNpub
    ? entries.find((e, i) => e.npub === currentUserNpub && i >= limit)
    : undefined;
  const runners = entries.length;

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.iconContainer}>
          <Ionicons name="trophy" size={18} color={theme.colors.gold} />
        </View>
        <View style={styles.titleContainer}>
          <Text style={styles.title}>{board.title}</Text>
          <Text style={styles.distance}>{board.label}</Text>
        </View>
        <View style={styles.countBadge}>
          <Ionicons name="people-outline" size={13} color={theme.colors.violetBright} />
          <Text style={styles.countText}>{runners}</Text>
        </View>
      </View>

      {shown.map((entry) => (
        <Row key={entry.npub} entry={entry} isYou={entry.npub === currentUserNpub} />
      ))}

      {entries.length > INITIAL_DISPLAY && (
        <TouchableOpacity
          style={styles.seeMoreButton}
          onPress={() => setShowAll(!showAll)}
          activeOpacity={0.75}
        >
          <Text style={styles.seeMoreText}>
            {showAll
              ? 'Show less'
              : `See more (${Math.min(entries.length, MAX_DISPLAY) - INITIAL_DISPLAY})`}
          </Text>
          <Ionicons
            name={showAll ? 'chevron-up' : 'chevron-down'}
            size={16}
            color={theme.colors.violetBright}
          />
        </TouchableOpacity>
      )}

      {you && (
        <>
          <View style={styles.separator}>
            <View style={styles.separatorLine} />
            <Text style={styles.separatorText}>Your position</Text>
            <View style={styles.separatorLine} />
          </View>
          <Row entry={you} isYou />
        </>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.colors.cardBackground,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  iconContainer: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: theme.colors.goldSoft,
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.3)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  titleContainer: {
    flex: 1,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    color: theme.colors.textBright,
    marginBottom: 2,
  },
  distance: {
    fontSize: 12,
    color: theme.colors.textMuted,
    fontWeight: '600',
  },
  countBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: theme.colors.violetMuted,
  },
  countText: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.violetBright,
  },
  runnerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.surface,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 10,
    marginTop: 8,
  },
  userPositionRow: {
    borderWidth: 1,
    borderColor: theme.colors.violetCore,
    backgroundColor: 'rgba(139, 92, 246, 0.16)',
  },
  rankBadge: {
    width: 26,
    height: 26,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  rankText: {
    fontSize: 12,
    fontWeight: '800',
  },
  runnerName: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: theme.colors.text,
    marginLeft: 10,
    marginRight: 10,
  },
  runnerNameYou: {
    color: theme.colors.textBright,
    fontWeight: '700',
  },
  runnerTime: {
    fontSize: 14,
    color: theme.colors.violetBright,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  seeMoreButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    marginTop: 6,
    gap: 6,
  },
  seeMoreText: {
    fontSize: 13,
    color: theme.colors.violetBright,
    fontWeight: '700',
  },
  separator: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 12,
    paddingHorizontal: 8,
  },
  separatorLine: {
    flex: 1,
    height: 1,
    backgroundColor: theme.colors.border,
  },
  separatorText: {
    color: theme.colors.textMuted,
    fontSize: 11,
    fontWeight: '700',
    marginHorizontal: 8,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
});
