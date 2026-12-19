/**
 * NostrProfilePublisher - Publishes kind 0 metadata events to Nostr
 * Handles profile updates, validation, and relay publishing
 */

import { NDKEvent } from '@nostr-dev-kit/ndk';
import { GlobalNDKService } from './GlobalNDKService';
import { UnifiedSigningService } from '../auth/UnifiedSigningService';
import { nostrProfileService } from './NostrProfileService';
import { getNpub } from '../../utils/nostrAuth';
import { npubToHex } from '../../utils/ndkConversion';
import { withTimeout, NOSTR_TIMEOUTS } from '../../utils/nostrTimeout';
import unifiedCache from '../cache/UnifiedNostrCache';
import { CacheKeys, CacheTTL } from '../../constants/cacheTTL';
import {
  isSafeHttpsUrl,
  isValidHex64,
  safeJsonParse,
  securityRateLimiter,
} from '../../utils/security';
import { mergeProfileMetadata } from '../../utils/profileValidation';

export interface EditableProfile {
  name?: string; // Display name
  display_name?: string; // Alternative display name field
  about?: string; // Bio/description
  picture?: string; // Profile picture URL
  banner?: string; // Banner image URL
  lud16?: string; // Lightning address
  website?: string; // Personal website
  nip05?: string; // NIP-05 verification (optional)
}

export interface ProfilePublishResult {
  success: boolean;
  eventId?: string;
  error?: string;
  publishedToRelays?: number;
  failedRelays?: string[];
}

interface ValidationResult {
  isValid: boolean;
  errors: string[];
}

export class NostrProfilePublisher {
  private static instance: NostrProfilePublisher;

  private constructor() {}

  static getInstance(): NostrProfilePublisher {
    if (!NostrProfilePublisher.instance) {
      NostrProfilePublisher.instance = new NostrProfilePublisher();
    }
    return NostrProfilePublisher.instance;
  }

  /**
   * Publish profile update to Nostr relays. Signs with whichever signer the
   * user has (nsec or Amber) and publishes through the shared NDK instance.
   */
  async publishProfileUpdate(
    profile: EditableProfile
  ): Promise<ProfilePublishResult> {
    try {
      if (!securityRateLimiter.allow('profile_publish', 3, 60_000)) {
        return { success: false, error: 'Please wait a moment before updating your profile again.' };
      }
      const validation = this.validateProfileData(profile);
      if (!validation.isValid) {
        return { success: false, error: validation.errors.join(', ') };
      }

      const signer = await UnifiedSigningService.getInstance().getSigner();
      if (!signer) {
        return { success: false, error: 'No signing key found. Please sign in again.' };
      }

      const ndk = await GlobalNDKService.getInstance();
      const user = await signer.user();
      const existingRaw = await this.fetchExistingKind0Raw(ndk, user.pubkey);

      const event = new NDKEvent(ndk);
      event.kind = 0;
      event.content = JSON.stringify(mergeProfileMetadata(existingRaw, profile));
      event.tags = [];
      event.created_at = Math.floor(Date.now() / 1000);

      // Both Amber (NIP-55) and Bunker (NIP-46) are external signers requiring approval window
      await withTimeout(
        event.sign(signer),
        NOSTR_TIMEOUTS.SIGN_AMBER,
        'Profile signing'
      );
      await GlobalNDKService.waitForMinimumConnection(1, 5000);
      const relays = await withTimeout(
        event.publish(),
        NOSTR_TIMEOUTS.PUBLISH,
        'Profile publishing'
      );
      const relayCount = relays?.size ?? 0;
      if (relayCount === 0) {
        return { success: false, error: 'Failed to publish to any relays' };
      }

      await this.updateProfileCache(profile);
      console.log(`✅ Profile published to ${relayCount} relays`);
      return { success: true, eventId: event.id, publishedToRelays: relayCount };
    } catch (error) {
      console.error('❌ NostrProfilePublisher: Error publishing profile:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to publish profile',
      };
    }
  }

  /**
   * Validate profile data before publishing
   */
  validateProfileData(profile: EditableProfile): ValidationResult {
    const errors: string[] = [];

    // Validate name length
    if (profile.name && profile.name.length > 50) {
      errors.push('Name must be 50 characters or less');
    }

    // Validate bio length
    if (profile.about && profile.about.length > 500) {
      errors.push('Bio must be 500 characters or less');
    }

    // Validate Lightning address format
    if (profile.lud16) {
      const lud16Pattern = /^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
      if (!lud16Pattern.test(profile.lud16)) {
        errors.push(
          'Invalid Lightning address format (should be like user@domain.com)'
        );
      }
    }

    // Validate URLs strictly: HTTPS-only + anti-SSRF private/loopback blocklist
    if (profile.picture && !isSafeHttpsUrl(profile.picture)) {
      errors.push('Profile picture must be a valid public https:// URL');
    }

    if (profile.banner && !isSafeHttpsUrl(profile.banner)) {
      errors.push('Banner must be a valid public https:// URL');
    }

    if (profile.website && !isSafeHttpsUrl(profile.website)) {
      errors.push('Website must be a valid public https:// URL');
    }

    // Validate NIP-05 format if provided
    if (profile.nip05) {
      const nip05Pattern = /^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
      if (!nip05Pattern.test(profile.nip05)) {
        errors.push('Invalid NIP-05 format (should be like user@domain.com)');
      }
    }

    return {
      isValid: errors.length === 0,
      errors,
    };
  }

  /**
   * Fetch the user's latest verified kind 0 metadata object from relays so editing
   * a profile in Kratos preserves fields written by RUNSTR or other Nostr clients
   * (e.g., lud06, pronouns, custom tags, or fields untouched by the form).
   */
  private async fetchExistingKind0Raw(
    ndk: Awaited<ReturnType<typeof GlobalNDKService.getInstance>>,
    pubkey: string
  ): Promise<Record<string, unknown>> {
    try {
      const hex = pubkey.toLowerCase();
      if (!isValidHex64(hex)) return {};
      const events = await withTimeout(
        ndk.fetchEvents({ kinds: [0], authors: [hex], limit: 4 }),
        3500,
        'Fetch existing kind 0'
      );
      const latest = Array.from(events)
        .filter((ev) => {
          if (!isValidHex64(ev.id) || ev.pubkey?.toLowerCase() !== hex) return false;
          try {
            return ev.verifySignature(false) === true;
          } catch {
            return false;
          }
        })
        .sort((a, b) => (b.created_at ?? 0) - (a.created_at ?? 0))[0];
      if (!latest?.content) return {};
      const parsed = safeJsonParse<Record<string, unknown>>(latest.content, 8192);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  /**
   * Update profile cache after successful publish
   * This triggers cache subscribers to update UI immediately
   */
  private async updateProfileCache(profile: EditableProfile): Promise<void> {
    try {
      const npub = await getNpub();
      const hexPubkey = npubToHex(npub || '');

      if (!npub || !hexPubkey) {
        console.warn('⚠️ Cannot update cache: missing npub or hexPubkey');
        return;
      }

      // Get existing user data from cache to preserve fields like role, teamId, etc.
      const existingUser = unifiedCache.getCached(
        CacheKeys.USER_PROFILE(hexPubkey)
      ) as any;

      // Merge existing data with new profile fields
      const updatedUser = {
        // Preserve existing fields
        ...(existingUser || {}),
        id: existingUser?.id || hexPubkey,
        npub: npub,
        createdAt: existingUser?.createdAt || new Date().toISOString(),
        lastSyncAt: new Date().toISOString(),

        // Update with new profile fields
        name: profile.display_name || profile.name || existingUser?.name || '',
        displayName:
          profile.display_name ||
          profile.name ||
          existingUser?.displayName ||
          '',
        bio: profile.about || '',
        picture: profile.picture || '',
        banner: profile.banner || '',
        lud16: profile.lud16 || '',
        website: profile.website || '',
        nip05: profile.nip05 || '',
      };

      // Update UnifiedNostrCache (this triggers cache subscribers!)
      await unifiedCache.set(
        CacheKeys.USER_PROFILE(hexPubkey),
        updatedUser,
        CacheTTL.USER_PROFILE,
        true // persist to AsyncStorage
      );

      // CRITICAL: Force refresh NostrProfileService cache
      // This service has its own 30-min cache that must be invalidated
      // otherwise getCurrentProfile() returns stale data
      await nostrProfileService.refreshProfile(npub);

      console.log(
        '✅ Profile cache updated with new data - UI will refresh automatically'
      );
    } catch (error) {
      console.error('Error updating profile cache:', error);
    }
  }

  /**
   * Get current profile data for editing
   */
  async getCurrentProfile(): Promise<EditableProfile | null> {
    try {
      const npub = await getNpub();
      if (!npub) return null;

      const profile = await nostrProfileService.getProfile(npub);
      if (!profile) return null;

      return {
        name: profile.name,
        display_name: profile.display_name,
        about: profile.about,
        picture: profile.picture,
        banner: profile.banner,
        lud16: profile.lud16,
        website: profile.website,
        nip05: profile.nip05,
      };
    } catch (error) {
      console.error('Error getting current profile:', error);
      return null;
    }
  }
}

export const nostrProfilePublisher = NostrProfilePublisher.getInstance();
