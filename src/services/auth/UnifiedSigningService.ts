/**
 * UnifiedSigningService - External-Signer-Only (Amber NIP-55 & Bunker NIP-46)
 *
 * Security Hardening:
 * - Local `nsec` private key storage and signing have been REMOVED completely.
 * - Kratos NEVER holds or accesses the user's Nostr private key.
 * - All signing & NIP-44 encryption run exclusively through:
 *   1. Amber (`com.greenart7c3.nostrsigner`, NIP-55 Android Intent signer)
 *   2. Remote Bunker (`bunker://`, NIP-46 over validated `wss://` relays)
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import type { NDKSigner, NostrEvent } from '@nostr-dev-kit/ndk';
import { AmberNDKSigner } from './amber/AmberNDKSigner';
import { BunkerAuthProvider } from './providers/bunkerAuthProvider';
import { GlobalNDKService } from '../nostr/GlobalNDKService';
import { Platform } from 'react-native';
import Constants from 'expo-constants';

export type AuthMethod = 'amber' | 'bunker' | null;

export interface SigningResult {
  success: boolean;
  signature?: string;
  error?: string;
}

export interface AuthDebugInfo {
  authMethod: 'amber' | 'bunker' | 'none';
  hasNsec: boolean;
  hasAmberPubkey: boolean;
  hasBunkerSession: boolean;
  storedAuthMethod: string | null;
  cachedAuthMethod: string | null;
  deviceInfo: {
    platform: string;
    osVersion: string;
    model: string;
  };
  appVersion: string;
}

export class UnifiedSigningService {
  private static instance: UnifiedSigningService;
  private cachedAuthMethod: AuthMethod = null;

  private constructor() {}

  static getInstance(): UnifiedSigningService {
    if (!UnifiedSigningService.instance) {
      UnifiedSigningService.instance = new UnifiedSigningService();
    }
    return UnifiedSigningService.instance;
  }

  /**
   * Detect active external signer method ('amber', 'bunker', or null).
   */
  async getAuthMethod(): Promise<AuthMethod> {
    try {
      if (this.cachedAuthMethod) {
        return this.cachedAuthMethod;
      }

      const storedMethod = await AsyncStorage.getItem('@runstr:auth_method');

      if (storedMethod === 'amber') {
        this.cachedAuthMethod = 'amber';
        return 'amber';
      }

      if (storedMethod === 'bunker') {
        const hasSession = await BunkerAuthProvider.hasStoredSession();
        if (hasSession) {
          this.cachedAuthMethod = 'bunker';
          return 'bunker';
        }
        return null;
      }

      // Check fallback markers for external signers only (NEVER local nsec)
      const amberPubkey = await AsyncStorage.getItem('@runstr:amber_pubkey');
      if (amberPubkey) {
        this.cachedAuthMethod = 'amber';
        return 'amber';
      }

      if (await BunkerAuthProvider.hasStoredSession()) {
        this.cachedAuthMethod = 'bunker';
        return 'bunker';
      }

      return null;
    } catch (error) {
      console.error('UnifiedSigningService: Error detecting auth method:', error);
      return null;
    }
  }

  /**
   * Obtain the active external signer (Amber NIP-55 or Bunker NIP-46).
   */
  async getSigner(): Promise<NDKSigner | null> {
    try {
      const authMethod = await this.getAuthMethod();

      if (authMethod === 'amber') {
        const signer = new AmberNDKSigner();
        await signer.blockUntilReady();
        const ndk = await GlobalNDKService.getInstance();
        ndk.signer = signer;
        return signer;
      }

      if (authMethod === 'bunker') {
        const signer = await BunkerAuthProvider.restoreSigner();
        if (!signer) {
          throw new Error('Remote bunker session missing. Please sign in again.');
        }
        const ndk = await GlobalNDKService.getInstance();
        ndk.signer = signer;
        return signer;
      }

      return null;
    } catch (error) {
      console.error('UnifiedSigningService: Error getting signer:', error);
      throw error;
    }
  }

  async signEvent(event: NostrEvent): Promise<string> {
    const signer = await this.getSigner();
    if (!signer) {
      throw new Error('No external signer connected. Sign in with Amber or Bunker.');
    }
    return signer.sign(event);
  }

  async canSign(): Promise<boolean> {
    try {
      return (await this.getAuthMethod()) !== null;
    } catch {
      return false;
    }
  }

  async getUserPubkey(): Promise<string | null> {
    try {
      const signer = await this.getSigner();
      if (!signer) return null;
      const user = await signer.user();
      return user.pubkey;
    } catch {
      return null;
    }
  }

  async getUserNpub(): Promise<string | null> {
    try {
      const signer = await this.getSigner();
      if (!signer) return null;
      const user = await signer.user();
      return user.npub;
    } catch {
      return null;
    }
  }

  clearCache(): void {
    this.cachedAuthMethod = null;
    BunkerAuthProvider.disposeActive();
  }

  /**
   * Always returns null — Kratos never stores or exposes raw private keys.
   */
  async getLegacyPrivateKeyHex(): Promise<null> {
    return null;
  }

  async getDebugInfo(): Promise<AuthDebugInfo> {
    try {
      const storedAuthMethod = await AsyncStorage.getItem('@runstr:auth_method');
      const amberPubkey = await AsyncStorage.getItem('@runstr:amber_pubkey');
      const hasBunkerSession = await BunkerAuthProvider.hasStoredSession();
      const authMethod = await this.getAuthMethod();

      return {
        authMethod: authMethod || 'none',
        hasNsec: false,
        hasAmberPubkey: !!amberPubkey,
        hasBunkerSession,
        storedAuthMethod,
        cachedAuthMethod: this.cachedAuthMethod,
        deviceInfo: {
          platform: Platform.OS,
          osVersion: Platform.Version?.toString() || 'unknown',
          model: Constants.deviceName || 'unknown',
        },
        appVersion: Constants.expoConfig?.version || '0.1.0',
      };
    } catch {
      return {
        authMethod: 'none',
        hasNsec: false,
        hasAmberPubkey: false,
        hasBunkerSession: false,
        storedAuthMethod: null,
        cachedAuthMethod: null,
        deviceInfo: {
          platform: Platform.OS,
          osVersion: 'unknown',
          model: 'unknown',
        },
        appVersion: '0.1.0',
      };
    }
  }
}

export default UnifiedSigningService;
