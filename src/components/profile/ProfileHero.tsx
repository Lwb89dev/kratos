/**
 * ProfileHero - Compact, sculpted Kratos athlete banner card.
 * Keeps vertical footprint tight so the central Hero Start Button commands Home.
 */

import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Image,
  TouchableOpacity,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTranslation } from 'react-i18next';
import { theme } from '../../styles/theme';
import { User } from '../../types';
import { Avatar } from '../ui/Avatar';
import { Skeleton } from '../ui/LoadingStates';

interface ProfileHeroProps {
  user: User | null;
  isLoading?: boolean;
  onEditPress?: () => void;
}

const AVATAR_SIZE = 54;

export const ProfileHero: React.FC<ProfileHeroProps> = ({
  user,
  isLoading = false,
  onEditPress,
}) => {
  const { t } = useTranslation('profile');
  const isLoadingProfile = isLoading || !user;
  const [bannerErrored, setBannerErrored] = useState(false);

  useEffect(() => {
    setBannerErrored(false);
  }, [user?.banner]);

  if (isLoadingProfile) {
    return (
      <View style={styles.container}>
        <View style={styles.row}>
          <Skeleton width={AVATAR_SIZE} height={AVATAR_SIZE} borderRadius={AVATAR_SIZE / 2} />
          <View style={styles.textArea}>
            <Skeleton width="50%" height={16} borderRadius={4} style={{ marginBottom: 6 }} />
            <Skeleton width="75%" height={12} borderRadius={4} />
          </View>
        </View>
      </View>
    );
  }

  const rawDisplayName = user.displayName || user.name || '';
  const displayName =
    rawDisplayName === '' || rawDisplayName === 'Anonymous Athlete'
      ? t('anonymousAthlete')
      : rawDisplayName;

  const rawBio = user.bio || '';
  const bio =
    rawBio === '' || rawBio === 'Welcome to RUNSTR! Tap to edit your profile.'
      ? 'Sovereign athlete on Nostr'
      : rawBio;

  const avatarUrl = user.picture || user.avatar || undefined;
  const bannerUri = user.banner || undefined;

  return (
    <View style={styles.container}>
      {bannerUri && !bannerErrored ? (
        <>
          <Image
            source={{ uri: bannerUri }}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
            onError={() => setBannerErrored(true)}
          />
          <LinearGradient
            colors={['rgba(11, 10, 18, 0.72)', 'rgba(17, 16, 26, 0.92)']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        </>
      ) : (
        <LinearGradient
          colors={['rgba(139, 92, 246, 0.22)', 'rgba(17, 16, 26, 0.96)', '#11101A']}
          locations={[0, 0.55, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      )}

      <View style={styles.row}>
        <View style={styles.avatarRing}>
          <Avatar
            name={displayName}
            imageUrl={avatarUrl}
            size={AVATAR_SIZE}
            style={styles.avatar}
          />
        </View>

        <View style={styles.textArea}>
          <View style={styles.nameRow}>
            <Text style={styles.name} numberOfLines={1}>
              {displayName}
            </Text>
          </View>
          {bio ? (
            <Text style={styles.bio} numberOfLines={1}>
              {bio}
            </Text>
          ) : null}
        </View>

        {onEditPress && (
          <TouchableOpacity
            style={styles.editButton}
            onPress={onEditPress}
            activeOpacity={0.75}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="create-outline" size={16} color={theme.colors.violetBright} />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.25)',
    borderRadius: 18,
    overflow: 'hidden',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatarRing: {
    padding: 2,
    borderRadius: (AVATAR_SIZE + 8) / 2,
    borderWidth: 1.5,
    borderColor: theme.colors.violetCore,
    backgroundColor: 'rgba(139, 92, 246, 0.14)',
  },
  avatar: {
    flexShrink: 0,
  },
  textArea: {
    flex: 1,
    justifyContent: 'center',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  name: {
    fontSize: 17,
    fontWeight: '700',
    color: theme.colors.textBright,
    letterSpacing: 0.2,
  },
  bio: {
    fontSize: 12,
    color: theme.colors.textSecondary,
    marginTop: 2,
  },
  editButton: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: 'rgba(139, 92, 246, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
