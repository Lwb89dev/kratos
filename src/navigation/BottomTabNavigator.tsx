/**
 * BottomTabNavigator - Kratos primary navigation with custom zero-clipping Obsidian Tab Bar.
 */

import React, { useState } from 'react';
import { Text, View, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import {
  createBottomTabNavigator,
  type BottomTabBarProps,
} from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { theme } from '../styles/theme';
import { ProfileScreen } from '../screens/ProfileScreen';
import { LeaderboardScreen } from '../screens/LeaderboardScreen';
import { useNavigationData } from '../contexts/NavigationDataContext';

export type BottomTabParamList = {
  Home: undefined;
  Leaderboard: undefined;
};

const TAB_META: Record<
  keyof BottomTabParamList,
  {
    label: string;
    activeIcon: keyof typeof Ionicons.glyphMap;
    inactiveIcon: keyof typeof Ionicons.glyphMap;
  }
> = {
  Home: {
    label: 'TRAIN',
    activeIcon: 'flash',
    inactiveIcon: 'flash-outline',
  },
  Leaderboard: {
    label: 'ARENA',
    activeIcon: 'trophy',
    inactiveIcon: 'trophy-outline',
  },
};

const Tab = createBottomTabNavigator<BottomTabParamList>();

interface KratosTabBarProps extends BottomTabBarProps {
  hidden?: boolean;
}

const KratosTabBar: React.FC<KratosTabBarProps> = ({ state, descriptors, navigation, hidden }) => {
  const insets = useSafeAreaInsets();
  if (hidden) return null;

  return (
    <View style={[styles.tabBar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
      {state.routes.map((route, index) => {
        const isFocused = state.index === index;
        const meta = TAB_META[route.name as keyof BottomTabParamList];
        const { options } = descriptors[route.key];

        const onPress = () => {
          const event = navigation.emit({
            type: 'tabPress',
            target: route.key,
            canPreventDefault: true,
          });
          if (!isFocused && !event.defaultPrevented) {
            navigation.navigate(route.name);
          }
        };

        return (
          <TouchableOpacity
            key={route.key}
            accessibilityRole="button"
            accessibilityState={isFocused ? { selected: true } : {}}
            accessibilityLabel={options.tabBarAccessibilityLabel}
            onPress={onPress}
            activeOpacity={0.8}
            style={styles.tabSlot}
          >
            <View style={[styles.tabPill, isFocused && styles.tabPillActive]}>
              <Ionicons
                name={isFocused ? meta.activeIcon : meta.inactiveIcon}
                size={18}
                color={isFocused ? '#FFFFFF' : theme.colors.textMuted}
              />
              <Text style={[styles.tabLabel, isFocused && styles.tabLabelActive]}>
                {meta.label}
              </Text>
            </View>
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

export const BottomTabNavigator: React.FC = () => {
  const { user, error, refresh } = useNavigationData();
  const [isRecording, setIsRecording] = useState(false);

  return (
    <Tab.Navigator
      tabBar={(props) => <KratosTabBar {...props} hidden={isRecording} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: theme.colors.background },
      }}
      initialRouteName="Home"
    >
      <Tab.Screen name="Home" options={{ title: 'Train', tabBarAccessibilityLabel: 'Train' }}>
        {() =>
          user ? (
            <ProfileScreen
              user={user}
              onRefresh={refresh}
              onWorkoutStateChange={setIsRecording}
            />
          ) : (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color={theme.colors.accent} />
              {error && <Text style={styles.loadingText}>{error}</Text>}
              {error && (
                <TouchableOpacity onPress={refresh} style={styles.retryButton}>
                  <Text style={styles.retryText}>Retry</Text>
                </TouchableOpacity>
              )}
            </View>
          )
        }
      </Tab.Screen>
      <Tab.Screen
        name="Leaderboard"
        component={LeaderboardScreen}
        options={{ title: 'Arena', tabBarAccessibilityLabel: 'Arena Leaderboard', lazy: true }}
      />
    </Tab.Navigator>
  );
};

const styles = StyleSheet.create({
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#0B0A12',
    borderTopWidth: 1,
    borderTopColor: 'rgba(139, 92, 246, 0.18)',
    paddingTop: 10,
    paddingHorizontal: 16,
  },
  tabSlot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: 999,
    minWidth: 132,
  },
  tabPillActive: {
    backgroundColor: 'rgba(139, 92, 246, 0.24)',
    borderWidth: 1,
    borderColor: 'rgba(168, 85, 247, 0.5)',
  },
  tabLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.4,
    color: theme.colors.textMuted,
  },
  tabLabelActive: {
    color: '#FFFFFF',
  },
  loadingContainer: {
    flex: 1,
    backgroundColor: theme.colors.background,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  loadingText: {
    color: theme.colors.text,
    fontSize: 15,
    textAlign: 'center',
    marginTop: 16,
    marginBottom: 16,
  },
  retryButton: {
    paddingHorizontal: 24,
    paddingVertical: 11,
    backgroundColor: theme.colors.accent,
    borderRadius: 12,
  },
  retryText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
});
