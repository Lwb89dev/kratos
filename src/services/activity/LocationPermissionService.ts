/**
 * LocationPermissionService - Pure AOSP Android location permission handling for Kratos
 * Uses React Native PermissionsAndroid + AospLocationService (zero expo-location / GMS).
 */

import { Alert, Linking, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { aospLocationService } from '../native/AospLocationService';

const PERMISSION_CHECK_KEY = '@kratos:location_permission_checked';
const BACKGROUND_PERMISSION_KEY = '@kratos:background_location_requested';

const ANDROID_10 = 29;
const ANDROID_11 = 30;
const ANDROID_12 = 31;
const ANDROID_14 = 34;

const getAndroidVersion = (): number => {
  return Platform.OS === 'android' ? (Platform.Version as number) : 0;
};

export type LocationPermissionStatus =
  | 'undetermined'
  | 'granted'
  | 'denied'
  | 'restricted'
  | 'background_granted'
  | 'background_denied';

export interface PermissionResult {
  foreground: LocationPermissionStatus;
  background: LocationPermissionStatus;
  canRequestBackground: boolean;
  shouldShowSettings: boolean;
}

class LocationPermissionService {
  private static instance: LocationPermissionService;

  private constructor() {}

  static getInstance(): LocationPermissionService {
    if (!LocationPermissionService.instance) {
      LocationPermissionService.instance = new LocationPermissionService();
    }
    return LocationPermissionService.instance;
  }

  async checkPermissionStatus(): Promise<PermissionResult> {
    try {
      const fgGranted = await aospLocationService.hasForegroundPermission();
      const bgGranted = await aospLocationService.hasBackgroundPermission();
      const hasRequestedBefore = await AsyncStorage.getItem(PERMISSION_CHECK_KEY);

      return {
        foreground: fgGranted ? 'granted' : hasRequestedBefore === 'true' ? 'denied' : 'undetermined',
        background: bgGranted ? 'granted' : fgGranted ? 'denied' : 'undetermined',
        canRequestBackground: fgGranted,
        shouldShowSettings: hasRequestedBefore === 'true' && !fgGranted,
      };
    } catch (error) {
      console.error('[LocationPermission] Error checking status:', error);
      return {
        foreground: 'undetermined',
        background: 'undetermined',
        canRequestBackground: false,
        shouldShowSettings: false,
      };
    }
  }

  async requestForegroundPermission(): Promise<boolean> {
    try {
      if (await aospLocationService.hasForegroundPermission()) {
        return true;
      }

      await AsyncStorage.setItem(PERMISSION_CHECK_KEY, 'true');
      const status = await aospLocationService.requestForegroundPermission();

      if (status === 'granted') {
        return true;
      }

      this.showPermissionDeniedAlert('foreground');
      return false;
    } catch (error) {
      console.error('[LocationPermission] Error requesting foreground permission:', error);
      return false;
    }
  }

  async requestBackgroundPermission(): Promise<boolean> {
    try {
      const androidVersion = getAndroidVersion();

      if (!(await aospLocationService.hasForegroundPermission())) {
        return false;
      }

      if (await aospLocationService.hasBackgroundPermission()) {
        return true;
      }

      if (androidVersion > 0 && androidVersion < ANDROID_10) {
        return true;
      }

      if (androidVersion >= ANDROID_14) {
        const status = await aospLocationService.requestBackgroundPermission();
        if (status === 'granted') {
          await AsyncStorage.setItem(BACKGROUND_PERMISSION_KEY, 'true');
          return true;
        }
        return this.showAndroid11BackgroundSettingsGuide();
      }

      if (androidVersion >= ANDROID_11) {
        return this.showAndroid11BackgroundSettingsGuide();
      }

      const status = await aospLocationService.requestBackgroundPermission();
      await AsyncStorage.setItem(BACKGROUND_PERMISSION_KEY, 'true');

      if (status === 'granted') {
        return true;
      }

      this.showBackgroundPermissionInfo();
      return false;
    } catch (error) {
      console.error('[LocationPermission] Error requesting background permission:', error);
      return false;
    }
  }

  async requestActivityTrackingPermissions(): Promise<{
    foreground: boolean;
    background: boolean;
  }> {
    const foregroundGranted = await this.requestForegroundPermission();
    if (!foregroundGranted) {
      return { foreground: false, background: false };
    }

    const backgroundGranted = await this.requestBackgroundPermission();
    return {
      foreground: foregroundGranted,
      background: backgroundGranted,
    };
  }

  async openLocationSettings(): Promise<void> {
    try {
      await Linking.openSettings();
    } catch (error) {
      console.error('[LocationPermission] Error opening settings:', error);
    }
  }

  private showPermissionDeniedAlert(type: 'foreground' | 'background'): void {
    Alert.alert(
      'Location Permission Required',
      type === 'foreground'
        ? 'Kratos needs AOSP GPS location access to record your workouts accurately. Please enable location permissions in Settings.'
        : 'Background location allows Kratos to keep tracking when the screen is locked or you switch apps.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Open Settings', onPress: () => this.openLocationSettings() },
      ]
    );
  }

  private showBackgroundPermissionInfo(): void {
    Alert.alert(
      'Background Tracking Available',
      'Your workout will be tracked while Kratos is open. For uninterrupted tracking with the screen off, enable "Allow all the time" in Settings.',
      [
        { text: 'OK', style: 'default' },
        { text: 'Open Settings', onPress: () => this.openLocationSettings() },
      ]
    );
  }

  private showAndroid11BackgroundSettingsGuide(): Promise<boolean> {
    return new Promise((resolve) => {
      Alert.alert(
        'Background Location Required',
        'To track workouts while using other apps or with the screen locked, Android requires enabling background location from Settings.\n\n' +
          'Tap "Open Settings", then:\n' +
          '1. Tap "Permissions"\n' +
          '2. Tap "Location"\n' +
          '3. Select "Allow all the time"',
        [
          {
            text: 'Skip for Now',
            style: 'cancel',
            onPress: () => resolve(false),
          },
          {
            text: 'Open Settings',
            onPress: async () => {
              await AsyncStorage.setItem(BACKGROUND_PERMISSION_KEY, 'true');
              await Linking.openSettings();
              resolve(false);
            },
          },
        ],
        { cancelable: false }
      );
    });
  }

  async checkPreciseLocationGranted(): Promise<{
    granted: boolean;
    isPrecise: boolean;
    androidVersion: number;
  }> {
    const androidVersion = getAndroidVersion();
    if (androidVersion < ANDROID_12) {
      return { granted: true, isPrecise: true, androidVersion };
    }

    try {
      const fgGranted = await aospLocationService.hasForegroundPermission();
      if (!fgGranted) {
        return { granted: false, isPrecise: false, androidVersion };
      }

      const isPrecise = await aospLocationService.hasPreciseLocationPermission();
      if (!isPrecise) {
        this.showPreciseLocationRequired();
      }
      return { granted: true, isPrecise, androidVersion };
    } catch (error) {
      console.error('[LocationPermission] Error checking precise location:', error);
      return { granted: false, isPrecise: false, androidVersion };
    }
  }

  private showPreciseLocationRequired(): void {
    Alert.alert(
      'Precise Location Needed',
      'You selected "Approximate" location, but GPS tracking requires "Precise" location for accurate distance and elevation.\n\n' +
        '1. Open Settings\n' +
        '2. Tap "Permissions" → "Location"\n' +
        '3. Enable "Use precise location"',
      [
        { text: 'Continue Anyway', style: 'cancel' },
        { text: 'Open Settings', onPress: () => this.openLocationSettings() },
      ]
    );
  }

  async resetPermissionFlags(): Promise<void> {
    await AsyncStorage.removeItem(PERMISSION_CHECK_KEY);
    await AsyncStorage.removeItem(BACKGROUND_PERMISSION_KEY);
  }
}

export const locationPermissionService = LocationPermissionService.getInstance();
