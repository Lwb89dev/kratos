/**
 * AospLocationService - Pure AOSP Android GPS bridge for Kratos
 *
 * Wraps the native Kotlin `KratosLocation` module (`android.location.LocationManager`
 * + `KratosLocationForegroundService`). Completely eliminates `expo-location`,
 * `expo-task-manager`, and `com.google.android.gms:play-services-location`.
 */

import {
  NativeEventEmitter,
  NativeModules,
  PermissionsAndroid,
  Platform,
  type EmitterSubscription,
} from 'react-native';

export interface AospLocationCoords {
  latitude: number;
  longitude: number;
  altitude: number | null;
  accuracy: number | null;
  speed: number | null;
  heading: number | null;
}

export interface AospLocationObject {
  coords: AospLocationCoords;
  timestamp: number;
  provider?: string;
}

export interface AospProviderStatus {
  locationServicesEnabled: boolean;
  gpsAvailable: boolean;
  networkAvailable: boolean;
}

export interface AospTrackingOptions {
  timeInterval?: number;
  distanceInterval?: number;
  notificationTitle?: string;
  notificationBody?: string;
}

export type GpsWarmupPhase = 'disabled' | 'acquiring' | 'cached' | 'locked';

export interface GpsWarmupSnapshot {
  phase: GpsWarmupPhase;
  cached: boolean;
  satellitesInView: number;
  satellitesUsed: number;
  location: AospLocationObject | null;
}

interface NativeKratosLocationModule {
  isLocationEnabled(): Promise<boolean>;
  getProviderStatus(): Promise<AospProviderStatus>;
  isTracking(): Promise<boolean>;
  startWarmup(): Promise<boolean>;
  stopWarmup(): Promise<boolean>;
  stopWarmupImmediately?(): Promise<boolean>;
  startTracking(options: AospTrackingOptions): Promise<boolean>;
  updateNotification(title: string, body: string): Promise<boolean>;
  stopTracking(): Promise<boolean>;
  drainBufferedLocations(): Promise<AospLocationObject[]>;
  getLastKnownPosition(): Promise<AospLocationObject | null>;
  getCurrentPosition(timeoutMs: number): Promise<AospLocationObject>;
  addListener(eventName: string): void;
  removeListeners(count: number): void;
}

const NativeKratosLocation: NativeKratosLocationModule | undefined =
  NativeModules.KratosLocation;

const EVENT_LOCATION_UPDATE = 'KratosLocationUpdate';
const EVENT_GPS_WARMUP = 'KratosGpsWarmup';

class AospLocationService {
  private emitter: NativeEventEmitter | null = null;

  private getEmitter(): NativeEventEmitter | null {
    if (!NativeKratosLocation) return null;
    if (!this.emitter) {
      this.emitter = new NativeEventEmitter(NativeKratosLocation as any);
    }
    return this.emitter;
  }

  isNativeAvailable(): boolean {
    return Platform.OS === 'android' && Boolean(NativeKratosLocation);
  }

  async hasForegroundPermission(): Promise<boolean> {
    if (Platform.OS !== 'android') return false;
    try {
      const fine = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION
      );
      if (fine) return true;
      return await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION
      );
    } catch {
      return false;
    }
  }

  async hasPreciseLocationPermission(): Promise<boolean> {
    if (Platform.OS !== 'android') return false;
    try {
      return await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION
      );
    } catch {
      return false;
    }
  }

  async hasBackgroundPermission(): Promise<boolean> {
    if (Platform.OS !== 'android') return false;
    const apiLevel = typeof Platform.Version === 'number' ? Platform.Version : 0;
    if (apiLevel < 29) {
      return this.hasForegroundPermission();
    }
    try {
      return await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.ACCESS_BACKGROUND_LOCATION
      );
    } catch {
      return false;
    }
  }

  async requestForegroundPermission(): Promise<'granted' | 'denied' | 'never_ask_again'> {
    if (Platform.OS !== 'android') return 'denied';
    try {
      const result = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
        {
          title: 'Kratos GPS Permission',
          message:
            'Kratos uses AOSP GPS directly (without Google Play Services) to record your workouts accurately.',
          buttonPositive: 'Allow',
          buttonNegative: 'Deny',
        }
      );
      if (result === PermissionsAndroid.RESULTS.GRANTED) return 'granted';
      if (result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) return 'never_ask_again';
      return 'denied';
    } catch {
      return 'denied';
    }
  }

  async requestBackgroundPermission(): Promise<'granted' | 'denied' | 'never_ask_again'> {
    if (Platform.OS !== 'android') return 'denied';
    const apiLevel = typeof Platform.Version === 'number' ? Platform.Version : 0;
    if (apiLevel < 29) {
      return (await this.hasForegroundPermission()) ? 'granted' : 'denied';
    }
    try {
      const result = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.ACCESS_BACKGROUND_LOCATION,
        {
          title: 'Background GPS Tracking',
          message:
            'Allow background location so Kratos keeps recording distance and elevation while your screen is locked.',
          buttonPositive: 'Allow',
          buttonNegative: 'Not now',
        }
      );
      if (result === PermissionsAndroid.RESULTS.GRANTED) return 'granted';
      if (result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) return 'never_ask_again';
      return 'denied';
    } catch {
      return 'denied';
    }
  }

  async isLocationEnabled(): Promise<boolean> {
    if (!NativeKratosLocation) return false;
    return NativeKratosLocation.isLocationEnabled();
  }

  async getProviderStatus(): Promise<AospProviderStatus> {
    if (!NativeKratosLocation) {
      return {
        locationServicesEnabled: false,
        gpsAvailable: false,
        networkAvailable: false,
      };
    }
    return NativeKratosLocation.getProviderStatus();
  }

  async isTracking(): Promise<boolean> {
    if (!NativeKratosLocation) return false;
    return NativeKratosLocation.isTracking();
  }

  async startTracking(options: AospTrackingOptions = {}): Promise<boolean> {
    if (!NativeKratosLocation) {
      throw new Error('KratosLocation native AOSP module is unavailable');
    }
    return NativeKratosLocation.startTracking(options);
  }

  async updateNotification(title: string, body: string): Promise<boolean> {
    if (!NativeKratosLocation) return false;
    return NativeKratosLocation.updateNotification(title, body);
  }

  async stopTracking(): Promise<boolean> {
    if (!NativeKratosLocation) return false;
    return NativeKratosLocation.stopTracking();
  }

  async drainBufferedLocations(): Promise<AospLocationObject[]> {
    if (!NativeKratosLocation) return [];
    return NativeKratosLocation.drainBufferedLocations();
  }

  async getLastKnownPosition(): Promise<AospLocationObject | null> {
    if (!NativeKratosLocation) return null;
    return NativeKratosLocation.getLastKnownPosition();
  }

  async getCurrentPosition(timeoutMs: number = 10000): Promise<AospLocationObject> {
    if (!NativeKratosLocation) {
      throw new Error('KratosLocation native AOSP module is unavailable');
    }
    return NativeKratosLocation.getCurrentPosition(timeoutMs);
  }

  async startWarmup(): Promise<boolean> {
    if (!NativeKratosLocation?.startWarmup) return false;
    return NativeKratosLocation.startWarmup();
  }

  async stopWarmup(): Promise<boolean> {
    if (!NativeKratosLocation?.stopWarmup) return false;
    return NativeKratosLocation.stopWarmup();
  }

  async stopWarmupImmediately(): Promise<boolean> {
    if (NativeKratosLocation?.stopWarmupImmediately) {
      return NativeKratosLocation.stopWarmupImmediately();
    }
    return this.stopWarmup();
  }

  subscribeWarmup(handler: (snapshot: GpsWarmupSnapshot) => void): () => void {
    const emitter = this.getEmitter();
    if (!emitter) {
      return () => {};
    }
    const sub: EmitterSubscription = emitter.addListener(EVENT_GPS_WARMUP, handler);
    return () => {
      sub.remove();
    };
  }

  subscribe(handler: (location: AospLocationObject) => void): () => void {
    const emitter = this.getEmitter();
    if (!emitter) {
      return () => {};
    }
    const sub: EmitterSubscription = emitter.addListener(
      EVENT_LOCATION_UPDATE,
      handler
    );
    return () => {
      sub.remove();
    };
  }
}

export const aospLocationService = new AospLocationService();
export default aospLocationService;
