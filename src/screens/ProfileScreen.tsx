/**
 * ProfileScreen - Unified profile page
 *
 * The signed-in user's home: profile hero and the running tracker.
 */

import React, { useState, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { OstrichRefreshScrollView } from '../components/ui/OstrichRefreshScrollView';
import { theme } from '../styles/theme';
import { TexturedBackground } from '../components/ui/TexturedBackground';
import type { User } from '../types';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import Toast from 'react-native-toast-message';
import { NostrFetchLogger } from '../utils/NostrFetchLogger';
import { ProfileHero } from '../components/profile/ProfileHero';
import { WarriorBadgesStrip } from '../components/badges/WarriorBadgesStrip';
import { BodyProfileStrip } from '../components/profile/BodyProfileStrip';
import { ScreenErrorBoundary } from '../components/ui/ScreenErrorBoundary';
import { TopBar } from '../components/ui/TopBar';
import { appPermissionService } from '../services/initialization/AppPermissionService';
import { PermissionRequestModal } from '../components/permissions/PermissionRequestModal';
import { RunningTrackerScreen } from './activity/RunningTrackerScreen';

interface ProfileScreenProps {
  user: User;
  onRefresh?: () => void | Promise<void>;
  onWorkoutStateChange?: (isActive: boolean) => void;
}

const ProfileScreenComponent: React.FC<ProfileScreenProps> = ({
  user,
  onRefresh,
  onWorkoutStateChange,
}) => {
  const navigation = useNavigation<any>();

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isWorkoutActive, setIsWorkoutActive] = useState(false);
  const [viewportHeight, setViewportHeight] = useState<number>(0);

  const handleWorkoutStateChange = useCallback(
    (active: boolean) => {
      setIsWorkoutActive(active);
      onWorkoutStateChange?.(active);
    },
    [onWorkoutStateChange]
  );

  // Location permission: null until the first check resolves, so the location gate never flashes
  const [permissionsReady, setPermissionsReady] = useState<boolean | null>(null);
  const [showPermissionModal, setShowPermissionModal] = useState(false);

  // Silent permission check — re-runs on focus so revoking in Settings re-gates the UI
  useFocusEffect(useCallback(() => {
    let isMounted = true;
    appPermissionService.checkAllPermissions().then((status) => {
      if (isMounted) setPermissionsReady(!!status.location);
    });
    return () => { isMounted = false; };
  }, []));

  const handleRefresh = useCallback(async () => {
    NostrFetchLogger.start('ProfileScreen.pullToRefresh');
    setIsRefreshing(true);
    try {
      const { GlobalNDKService: NDK } = require('../services/nostr/GlobalNDKService');
      const { DirectNostrProfileService: DPS } = require('../services/user/directNostrProfileService');

      // Kick off NDK reconnect, then fan out all independent fetches in
      // parallel. NDK internally queues subscriptions if connection isn't
      // ready yet, so the profile + section fetches won't miss events.
      await NDK.reconnect().catch(() => {});
      await Promise.all([
        DPS.getCurrentUserProfile(true).catch(() => {}),
        onRefresh?.() ?? Promise.resolve(),
      ]);
      NostrFetchLogger.end('ProfileScreen.pullToRefresh', 1, 'success');
    } catch (error) {
      NostrFetchLogger.error('ProfileScreen.pullToRefresh', error as Error);
      Toast.show({ type: 'error', text1: 'Refresh failed', text2: 'Check your connection and try again', position: 'bottom', visibilityTime: 3000 });
    } finally { setIsRefreshing(false); }
  }, [onRefresh]);

  const handleEditPress = useCallback(() => {
    const parent = navigation.getParent();
    (parent || navigation).navigate('ProfileEdit' as any);
  }, [navigation]);

  const handleBadgesPress = useCallback(() => {
    const parent = navigation.getParent();
    (parent || navigation).navigate('WarriorBadges' as any);
  }, [navigation]);

  const handleBodyProfilePress = useCallback(() => {
    const parent = navigation.getParent();
    (parent || navigation).navigate('BodyProfile' as any);
  }, [navigation]);

  const renderTracker = () => {
    if (permissionsReady === null) return null;
    // The tracker needs location before it can start
    if (!permissionsReady) {
      return (
        <View style={styles.permissionGate}>
          <TouchableOpacity
            style={styles.permissionCircle}
            onPress={() => setShowPermissionModal(true)}
            activeOpacity={0.8}
          >
            <View style={styles.permissionInnerRing}>
              <Text style={styles.permissionCircleText}>ENABLE{'\n'}AOSP GPS</Text>
              <Text style={styles.permissionCircleHint}>TAP TO UNLOCK TRACKER</Text>
            </View>
          </TouchableOpacity>
        </View>
      );
    }

    // The app tracks running only. A render-time crash inside an active tracker
    // used to white-screen the whole app (and lose the workout). The in-progress
    // session lives in the simpleRunTracker singleton, so "Retry" re-mounts the
    // tracker and resumes it.
    return (
      <ScreenErrorBoundary screenName="Workout Tracker">
        <RunningTrackerScreen onWorkoutStateChange={handleWorkoutStateChange} />
      </ScreenErrorBoundary>
    );
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: theme.colors.background }}>
      {/* edges={[]} — the SafeAreaView above already applies the top inset.
          TexturedBackground defaults to edges={['top']}, which would double the
          inset and push the TopBar down. */}
      <TexturedBackground edges={[]}>
        {/* Header — hidden during active workout */}
      {!isWorkoutActive && (
        <TopBar />
      )}

      {/* Owner view — same container + scroll wrapper whether workout is active
          or not, so the tracker component below keeps a stable position in the
          tree and React does not unmount it when isWorkoutActive flips.
          scrollEnabled toggles pull-to-refresh off during a workout. */}
      <View
        style={isWorkoutActive ? styles.fullScreenTracker : styles.ownerContent}
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          if (h > 0 && Math.abs(h - viewportHeight) > 1) {
            setViewportHeight(h);
          }
        }}
      >
          <OstrichRefreshScrollView
            style={styles.ownerScroll}
            contentContainerStyle={
              isWorkoutActive && viewportHeight > 0
                ? { height: viewportHeight }
                : styles.ownerScrollContent
            }
            refreshing={!isWorkoutActive && isRefreshing}
            onRefresh={handleRefresh}
            scrollEnabled={!isWorkoutActive}
            nestedScrollEnabled={true}
            showsVerticalScrollIndicator={false}
          >
            {!isWorkoutActive && (
              <View style={styles.sectionGap}>
                <ProfileHero user={user} onEditPress={handleEditPress} />
                <View style={{ marginTop: 10 }}>
                  <WarriorBadgesStrip onPress={handleBadgesPress} />
                </View>
                <View style={{ marginTop: 8 }}>
                  <BodyProfileStrip onPress={handleBodyProfilePress} />
                </View>
              </View>
            )}

            <View style={styles.trackerContainer}>
              {renderTracker()}
            </View>
          </OstrichRefreshScrollView>
        </View>

      {/* Permission modal — shown when user taps "enable location" */}
      {showPermissionModal && (
        <PermissionRequestModal
          visible={true}
          onComplete={async () => {
            setShowPermissionModal(false);
            // Re-verify actual OS status — user may have denied in the system dialog
            const status = await appPermissionService.checkAllPermissions();
            if (status.location) {
              setPermissionsReady(true);
            }
          }}
        />
      )}

      </TexturedBackground>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  ownerContent: { flex: 1, paddingHorizontal: 16, paddingBottom: 16 },
  ownerScroll: { flex: 1 },
  ownerScrollContent: { flexGrow: 1, paddingTop: 8 },
  activeScrollContent: { flex: 1 },
  sectionGap: { marginBottom: 12 },
  trackerContainer: {
    flex: 1,
  },
  fullScreenTracker: {
    flex: 1,
  },
  permissionGate: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    minHeight: 260,
  },
  permissionCircle: {
    width: 244,
    height: 244,
    borderRadius: 122,
    borderWidth: 2,
    borderColor: 'rgba(168, 85, 247, 0.55)',
    backgroundColor: 'rgba(139, 92, 246, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#8B5CF6',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.45,
    shadowRadius: 24,
    elevation: 10,
  },
  permissionInnerRing: {
    width: 214,
    height: 214,
    borderRadius: 107,
    borderWidth: 1,
    borderColor: 'rgba(168, 85, 247, 0.35)',
    backgroundColor: 'rgba(14, 11, 24, 0.9)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  permissionCircleText: {
    fontSize: 21,
    fontWeight: '800',
    color: theme.colors.textBright,
    letterSpacing: 1.6,
    textAlign: 'center',
  },
  permissionCircleHint: {
    fontSize: 11,
    color: theme.colors.violetBright,
    marginTop: 8,
    fontWeight: '700',
    letterSpacing: 1.4,
  },
});

export const ProfileScreen = React.memo(ProfileScreenComponent);
