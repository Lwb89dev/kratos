/**
 * Authentication Service - External-Signer-Only (Amber NIP-55 & Bunker NIP-46)
 *
 * Security Hardening:
 * - Zero local `nsec` storage, import, or generation.
 * - Any legacy `nsec` left on disk from pre-hardening builds is automatically
 *   purged on launch while preserving encrypted local workouts in the account's stash.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { clearNostrStorage } from '../../utils/nostr';
import type { ApiResponse, AuthResult } from '../../types';
import { AmberAuthProvider } from './providers/amberAuthProvider';
import { BunkerAuthProvider } from './providers/bunkerAuthProvider';
import { SecureNsecStorage } from './SecureNsecStorage';
import {
  stashRunsForSignOut,
  claimStashedRuns,
} from '../fitness/accountRunStash';
import { encryptedVaultService } from '../native/EncryptedVaultService';
import { aospLocationService } from '../native/AospLocationService';
import { spellboundNotificationService } from '../native/SpellboundNotificationService';

const HEX_PUBKEY_KEY = '@runstr:hex_pubkey';
const LEGACY_NSEC_PURGED_NOTICE_KEY = '@kratos:legacy_nsec_purged_notice';

const claimRunsForSignedInUser = async () =>
  claimStashedRuns(await AsyncStorage.getItem(HEX_PUBKEY_KEY));

export class AuthService {
  /**
   * Proactively purge any legacy local `nsec` key material from older builds.
   * If the user was previously signed in via local `nsec`, their encrypted local
   * workouts are safely stashed under their pubkey and they are returned to Login
   * to reconnect via Amber (NIP-55) or Bunker (NIP-46).
   *
   * @returns true if a legacy `nsec` session was purged.
   */
  static async purgeLegacyNsecSessions(): Promise<boolean> {
    try {
      const storedMethod = await AsyncStorage.getItem('@runstr:auth_method');
      const hasLegacySecureNsec = await SecureNsecStorage.hasNsec().catch(() => false);
      const hasLegacyPlainNsec = !!(await AsyncStorage.getItem('@runstr:user_nsec'));
      const hasLegacyEncNsec = !!(await AsyncStorage.getItem('@runstr:nsec_encrypted'));

      const isLegacyLocalKeySession =
        storedMethod === 'nostr' ||
        (!storedMethod && (hasLegacySecureNsec || hasLegacyPlainNsec || hasLegacyEncNsec));

      // Always scrub any residual nsec artifacts regardless of current auth method
      if (hasLegacySecureNsec || hasLegacyPlainNsec || hasLegacyEncNsec) {
        await SecureNsecStorage.clearNsec().catch(() => {});
        await SecureStore.deleteItemAsync('user_nsec_secure').catch(() => {});
        await AsyncStorage.multiRemove([
          '@runstr:user_nsec',
          '@runstr:nsec_encrypted',
          '@runstr:encryption_key',
        ]).catch(() => {});
      }

      if (isLegacyLocalKeySession) {
        // Stash encrypted runs under their pubkey so reconnecting via Amber/Bunker brings them back
        await stashRunsForSignOut(await AsyncStorage.getItem(HEX_PUBKEY_KEY));
        await clearNostrStorage();
        await AsyncStorage.setItem(LEGACY_NSEC_PURGED_NOTICE_KEY, 'true');
        return true;
      }

      return false;
    } catch {
      return false;
    }
  }

  static async consumeLegacyNsecPurgedNotice(): Promise<boolean> {
    try {
      const flag = await AsyncStorage.getItem(LEGACY_NSEC_PURGED_NOTICE_KEY);
      if (flag === 'true') {
        await AsyncStorage.removeItem(LEGACY_NSEC_PURGED_NOTICE_KEY);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  /**
   * Sign out with full signer, cache, and encrypted stash cleanup.
   */
  static async signOut(): Promise<ApiResponse> {
    try {
      // Immediately terminate any warm GNSS chip / active tracking & wipe transient caches
      await aospLocationService.stopWarmupImmediately().catch(() => {});
      if (await aospLocationService.isTracking().catch(() => false)) {
        await aospLocationService.stopTracking().catch(() => {});
      }
      await spellboundNotificationService.cancelAllNotifications().catch(() => {});
      await encryptedVaultService.purgeTransientCaches().catch(() => {});

      await stashRunsForSignOut(await AsyncStorage.getItem(HEX_PUBKEY_KEY));
      await BunkerAuthProvider.clearSession();
      await clearNostrStorage();

      try {
        const { GlobalNDKService } = await import('../nostr/GlobalNDKService');
        const ndk = await GlobalNDKService.getInstance();
        ndk.signer = undefined;
      } catch {}

      await AsyncStorage.multiRemove([
        '@runstr:wallet_proofs',
        '@runstr:wallet_pubkey',
        '@runstr:wallet_mint',
        '@runstr:hex_pubkey',
        '@runstr:tx_history',
        '@runstr:last_sync',
        '@kratos:pending_rebroadcast', // signed notes of the account that leaves
        '@runstr:onboarding_completed',
      ]);

      try {
        const { appCache } = await import('../../utils/cache');
        await appCache.clear();
      } catch {}

      try {
        const { UnifiedSigningService } = await import('./UnifiedSigningService');
        UnifiedSigningService.getInstance().clearCache();
      } catch {}

      try {
        await SecureStore.deleteItemAsync('nwc_string');
        await SecureStore.deleteItemAsync('user_nsec_secure');
      } catch {}

      try {
        const unifiedCache = (await import('../cache/UnifiedNostrCache')).default;
        await unifiedCache.clear();
      } catch {}

      await AsyncStorage.multiRemove([
        '@runstr:app_init_completed',
        '@runstr:first_launch',
        '@runstr:is_new_signup',
        '@runstr:session_state',
        '@runstr:gps_points',
        '@runstr:nutzap_wallet',
        '@runstr:daily_step_data',
        '@runstr:streak_data',
        'nwc_manual_connection',
        '@runstr:running_bitcoin_joined',
        '@runstr:running_bitcoin_rewards_claimed',
        '@runstr:club_id',
        '@runstr:club_name',
        '@runstr:club_role',
        '@runstr:club_reconciled_at',
        '@runstr:selected_team_id',
        '@runstr:charity_stats',
        '@runstr:reward_lightning_address',
        '@runstr:lightning_address',
      ]).catch(() => {});

      return { success: true, message: 'Successfully signed out' };
    } catch {
      return { success: false, error: 'Failed to sign out' };
    }
  }

  /**
   * Check if user has an active external-signer session (Amber or Bunker).
   */
  static async isAuthenticated(): Promise<boolean> {
    try {
      const method = await AsyncStorage.getItem('@runstr:auth_method');
      if (method === 'amber') {
        const pubkey = await AsyncStorage.getItem('@runstr:amber_pubkey');
        return !!pubkey;
      }
      if (method === 'bunker') {
        return BunkerAuthProvider.hasStoredSession();
      }
      return false;
    } catch {
      return false;
    }
  }

  /**
   * Sign in with Amber (NIP-55 Android Signer).
   */
  static async signInWithAmber(): Promise<AuthResult> {
    try {
      const isAvailable = await AmberAuthProvider.isAvailable();
      if (!isAvailable) {
        return {
          success: false,
          error: 'Amber (NIP-55) is only supported on Android.',
        };
      }

      const amberProvider = new AmberAuthProvider();
      const result = await amberProvider.signIn();
      if (!result.success) return result;

      await BunkerAuthProvider.clearSession();
      await claimRunsForSignedInUser();
      return result;
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Amber Sign-In failed',
      };
    }
  }

  /**
   * Sign in with a NIP-46 remote signer (`bunker://...`).
   */
  static async signInWithBunker(bunkerUri: string): Promise<AuthResult> {
    try {
      const bunkerProvider = new BunkerAuthProvider();
      const result = await bunkerProvider.signIn(bunkerUri);
      if (!result.success) return result;

      await claimRunsForSignedInUser();
      return result;
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Bunker Sign-In failed',
      };
    }
  }
}
