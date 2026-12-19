/**
 * KratosNip58Service — Secure client-side NIP-58 & Milestone Note Nostr integration
 *
 * Security invariants:
 * - Official NIP-58 issuer private keys NEVER exist in the client.
 * - Verifies Schnorr signatures (`verifySignature(false)`) on every fetched kind 30009,
 *   kind 8, and kind 10008 event.
 * - Pins `KRATOS_BADGE_ISSUER_PUBKEY` (when empty, NIP-58 official claim stays cleanly disabled
 *   while local achievements & opt-in kind 1 milestone sharing remain fully available).
 * - Non-destructive `kind: 10008` update: fetches existing profile badges first and ABORTS
 *   if no relay responded, preventing accidental wipe of badges from Roadstr/Damus/Primal.
 * - Uses external signers only (Amber NIP-55 / Remote Bunker NIP-46) and rate limiting.
 */

import Constants from 'expo-constants';
import {
  NDKEvent,
  NDKRelaySet,
  NDKSubscriptionCacheUsage,
  type NDKFilter,
  type NDKKind,
} from '@nostr-dev-kit/ndk';
import { GlobalNDKService } from '../nostr/GlobalNDKService';
import { UnifiedSigningService } from '../auth/UnifiedSigningService';
import { withTimeout, NOSTR_TIMEOUTS } from '../../utils/nostrTimeout';
import { isValidHex64, securityRateLimiter } from '../../utils/security';
import {
  KRATOS_BADGE_ISSUER_PUBKEY,
  type WarriorBadgeDefinition,
} from '../../config/warriorBadges';
import {
  NIP58_BADGE_AWARD_KIND,
  NIP58_BADGE_DEFINITION_KIND,
  NIP58_PROFILE_BADGES_KIND,
  buildBadgeReference,
  buildMilestoneShareNote1,
  buildProfileBadgesDraft,
  parseBadgeAward,
  parseBadgeDefinition,
  type Nip58BadgeAward,
} from './Nip58BadgeProtocol';
import { WarriorBadgeStorageService } from './WarriorBadgeStorageService';

const MAX_EVENTS_PER_QUERY = 100;
const RELAY_TIMEOUT_MS = 4500;

export type Nip58ActionResult =
  | { status: 'success'; eventId: string }
  | { status: 'issuer_unconfigured' }
  | { status: 'no_award_found' }
  | { status: 'no_signer' }
  | { status: 'rate_limited' }
  | { status: 'relay_unreachable' }
  | { status: 'failed'; message: string };

async function fetchVerifiedEvents(
  filter: NDKFilter,
  maxEvents: number = MAX_EVENTS_PER_QUERY
): Promise<{ events: NDKEvent[]; respondedRelays: number }> {
  const ndk = await GlobalNDKService.getInstance();
  const urls = [...ndk.pool.relays.keys()];
  if (urls.length === 0) return { events: [], respondedRelays: 0 };

  const seen = new Map<string, NDKEvent>();
  let respondedRelays = 0;

  const subs = urls.map((url) =>
    ndk.subscribe(filter, {
      closeOnEose: true,
      cacheUsage: NDKSubscriptionCacheUsage.ONLY_RELAY,
      relaySet: NDKRelaySet.fromRelayUrls([url], ndk),
    })
  );

  await new Promise<void>((resolve) => {
    let finished = false;
    let eoseCount = 0;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(cap);
      resolve();
    };
    const cap = setTimeout(finish, RELAY_TIMEOUT_MS);

    for (const sub of subs) {
      sub.on('event', (e: NDKEvent) => {
        if (finished || seen.size >= maxEvents) return;
        if (!isValidHex64(e.id) || !isValidHex64(e.pubkey)) return;
        if (seen.has(e.id)) return;
        if (Array.isArray(e.tags) && e.tags.length > 256) return;
        try {
          if (e.verifySignature(false) !== true) return;
        } catch {
          return;
        }
        seen.set(e.id, e);
        if (seen.size >= maxEvents) finish();
      });
      sub.once('eose', () => {
        respondedRelays++;
        eoseCount++;
        if (eoseCount >= subs.length) {
          finish();
        } else if (eoseCount === 1) {
          setTimeout(finish, 700);
        }
      });
    }
  });

  for (const sub of subs) {
    sub.removeAllListeners('event');
    sub.removeAllListeners('eose');
    sub.stop();
  }

  return { events: [...seen.values()], respondedRelays };
}

class KratosNip58ServiceClass {
  isOfficialIssuerConfigured(): boolean {
    return isValidHex64(KRATOS_BADGE_ISSUER_PUBKEY);
  }

  /**
   * Fetches and cryptographically verifies both the issuer's `kind: 30009` badge definition
   * (with a safe HTTPS raster image) and a matching `kind: 8` award for `recipientPubkeyHex`.
   */
  async findVerifiedAward(
    badgeId: string,
    recipientPubkeyHex: string
  ): Promise<Nip58BadgeAward | null> {
    if (!this.isOfficialIssuerConfigured()) return null;
    const recipient = recipientPubkeyHex.trim().toLowerCase();
    if (!isValidHex64(recipient)) return null;

    const ref = buildBadgeReference(KRATOS_BADGE_ISSUER_PUBKEY, badgeId);
    if (!ref) return null;

    // 1. Verify the signed kind 30009 definition with a valid HTTPS raster image
    const { events: defEvents } = await fetchVerifiedEvents(
      {
        kinds: [NIP58_BADGE_DEFINITION_KIND as NDKKind],
        authors: [ref.issuerPubkey],
        '#d': [ref.identifier],
        limit: 4,
      },
      4
    );

    const hasValidDef = defEvents.some((ev) => {
      const def = parseBadgeDefinition(
        {
          id: ev.id,
          pubkey: ev.pubkey,
          kind: ev.kind ?? -1,
          created_at: ev.created_at ?? 0,
          tags: ev.tags,
        },
        () => ev.verifySignature(false) === true
      );
      return def !== null && def.reference.address === ref.address && !!def.imageUrl;
    });

    if (!hasValidDef) return null;

    // 2. Fetch and verify matching kind 8 awards addressed to recipient
    const { events: awardEvents } = await fetchVerifiedEvents(
      {
        kinds: [NIP58_BADGE_AWARD_KIND as NDKKind],
        authors: [ref.issuerPubkey],
        '#p': [recipient],
        limit: 100,
      },
      100
    );

    const awards = awardEvents
      .map((ev) =>
        parseBadgeAward(
          {
            id: ev.id,
            pubkey: ev.pubkey,
            kind: ev.kind ?? -1,
            created_at: ev.created_at ?? 0,
            tags: ev.tags,
          },
          () => ev.verifySignature(false) === true
        )
      )
      .filter(
        (a): a is Nip58BadgeAward =>
          a !== null && a.reference.address === ref.address && a.recipients.includes(recipient)
      )
      .sort((a, b) => b.createdAt - a.createdAt);

    return awards[0] ?? null;
  }

  /**
   * Explicitly adds a verified Kratos NIP-58 award to the active user's `kind: 10008`
   * Profile Badges event, preserving every existing badge from all other Nostr apps.
   */
  async addBadgeToNostrProfile(badgeId: string): Promise<Nip58ActionResult> {
    if (!this.isOfficialIssuerConfigured()) {
      return { status: 'issuer_unconfigured' };
    }
    if (!securityRateLimiter.allow('nostr_nip58_profile_update', 5, 60_000)) {
      return { status: 'rate_limited' };
    }

    try {
      const signer = await UnifiedSigningService.getInstance().getSigner();
      if (!signer) return { status: 'no_signer' };

      const user = await signer.user();
      const ownerPubkey = user.pubkey.toLowerCase();
      if (!isValidHex64(ownerPubkey)) return { status: 'no_signer' };

      const award = await this.findVerifiedAward(badgeId, ownerPubkey);
      if (!award) return { status: 'no_award_found' };

      // Fetch latest kind 10008 from relays; abort if zero relays answered to never wipe existing badges
      const { events: profileEvents, respondedRelays } = await fetchVerifiedEvents(
        {
          kinds: [NIP58_PROFILE_BADGES_KIND as NDKKind],
          authors: [ownerPubkey],
          limit: 4,
        },
        4
      );
      if (respondedRelays === 0) {
        return { status: 'relay_unreachable' };
      }

      const latestProfile = profileEvents
        .filter((e) => e.pubkey.toLowerCase() === ownerPubkey)
        .sort((a, b) => {
          const dt = (b.created_at ?? 0) - (a.created_at ?? 0);
          return dt !== 0 ? dt : b.id.localeCompare(a.id);
        })[0];

      const draft = buildProfileBadgesDraft({
        ownerPubkey,
        createdAt: Math.floor(Date.now() / 1000),
        existingTags: latestProfile?.tags ?? [],
        acceptedAward: award,
      });
      if (!draft) {
        return { status: 'failed', message: 'Could not construct valid NIP-58 profile badges event' };
      }

      const ndk = await GlobalNDKService.getInstance();
      const ndkEvent = new NDKEvent(ndk);
      ndkEvent.kind = draft.kind;
      ndkEvent.created_at = draft.created_at;
      ndkEvent.tags = draft.tags;
      ndkEvent.content = draft.content;

      await withTimeout(
        ndkEvent.sign(signer),
        NOSTR_TIMEOUTS.SIGN_AMBER,
        'NIP-58 profile badges signing'
      );

      const published = await withTimeout(
        ndkEvent.publish(),
        NOSTR_TIMEOUTS.PUBLISH,
        'NIP-58 profile badges publish'
      );
      if ((published?.size ?? 0) === 0 || !ndkEvent.id) {
        return { status: 'relay_unreachable' };
      }

      await WarriorBadgeStorageService.markBadgeNostrState(badgeId, {
        nip58AwardEventId: award.eventId,
        shownOnNostrProfile: true,
      });

      return { status: 'success', eventId: ndkEvent.id };
    } catch (error) {
      return {
        status: 'failed',
        message: error instanceof Error ? error.message : 'NIP-58 publish failed',
      };
    }
  }

  /**
   * Publishes an explicit, opt-in `kind: 1` milestone celebration note (ZERO GPS data).
   * Must only be called after user confirmation in the badge preview modal.
   */
  async publishMilestoneNote(
    badge: WarriorBadgeDefinition,
    validatedMeters: number,
    unitSystem: 'metric' | 'imperial' = 'metric'
  ): Promise<Nip58ActionResult> {
    if (!securityRateLimiter.allow('nostr_badge_share_note', 4, 60_000)) {
      return { status: 'rate_limited' };
    }

    try {
      const signer = await UnifiedSigningService.getInstance().getSigner();
      if (!signer) return { status: 'no_signer' };

      const version = Constants.expoConfig?.version || '0.2.1';
      const draft = buildMilestoneShareNote1({
        badge,
        validatedMeters,
        unitSystem,
        clientVersion: version,
      });

      const ndk = await GlobalNDKService.getInstance();
      const ndkEvent = new NDKEvent(ndk);
      ndkEvent.kind = draft.kind;
      ndkEvent.created_at = draft.created_at;
      ndkEvent.tags = draft.tags;
      ndkEvent.content = draft.content;

      await withTimeout(
        ndkEvent.sign(signer),
        NOSTR_TIMEOUTS.SIGN_AMBER,
        'Milestone note signing'
      );

      if (!(await GlobalNDKService.waitForMinimumConnection(1, 5000))) {
        return { status: 'relay_unreachable' };
      }

      const published = await withTimeout(
        ndkEvent.publish(),
        NOSTR_TIMEOUTS.PUBLISH,
        'Milestone note publish'
      );
      if ((published?.size ?? 0) === 0 || !ndkEvent.id) {
        return { status: 'relay_unreachable' };
      }

      await WarriorBadgeStorageService.markBadgeNostrState(badge.id, {
        sharedAsNoteEventId: ndkEvent.id,
      });

      return { status: 'success', eventId: ndkEvent.id };
    } catch (error) {
      return {
        status: 'failed',
        message: error instanceof Error ? error.message : 'Note publish failed',
      };
    }
  }
}

export const KratosNip58Service = new KratosNip58ServiceClass();
