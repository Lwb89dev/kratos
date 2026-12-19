/**
 * Nip58BadgeProtocol — Strict NIP-58 builders, parsers & anti-doxxing share builders
 * (Pure TypeScript — zero React Native / NDK imports — 100% unit-testable)
 *
 * Adapted from Roadstr's `Nip58Protocol.kt` with Kratos security hardening:
 * - kind 30009: Badge Definition (issuer-signed, HTTPS raster image only — rejects SVG/SSRF)
 * - kind 8:     Immutable Badge Award (issuer-signed, must match pinned issuer & `a` tag)
 * - kind 10008: Profile Badges (user-owned, strictly non-destructive merge preserving all
 *               existing badges and badge sets from other apps like Roadstr/Damus/Primal)
 * - kind 30008: Badge Sets (optional)
 * - kind 1:     Optional privacy-clean milestone showcase note (ZERO GPS coords/routes)
 */

import {
  isSafeHttpsUrl,
  isValidHex64,
  sanitizeText,
} from '../../utils/security';
import { MOVEMENT_ACTIVITIES } from '../../config/activities';
import type { WarriorBadgeDefinition } from '../../config/warriorBadges';

export const NIP58_BADGE_AWARD_KIND = 8;
export const NIP58_PROFILE_BADGES_KIND = 10008;
export const NIP58_BADGE_SET_KIND = 30008;
export const NIP58_BADGE_DEFINITION_KIND = 30009;

const MAX_IDENTIFIER_LEN = 128;
const MAX_TAGS = 256;

export interface Nip58BadgeReference {
  issuerPubkey: string;
  identifier: string;
  address: string;
}

export interface Nip58BadgeDefinition {
  reference: Nip58BadgeReference;
  name?: string;
  description?: string;
  imageUrl?: string;
  thumbnailUrls: string[];
}

export interface Nip58BadgeAward {
  eventId: string;
  reference: Nip58BadgeReference;
  recipients: string[];
  createdAt: number;
  relayHint?: string;
}

export interface UnsignedNostrEventDraft {
  kind: number;
  created_at: number;
  tags: string[][];
  content: string;
}

export interface RawNip58Event {
  id: string;
  pubkey: string;
  kind: number;
  created_at: number;
  tags?: string[][];
  content?: string;
}

export function isValidNip58Identifier(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (value.length < 1 || value.length > MAX_IDENTIFIER_LEN) return false;
  if (/[\x00-\x1F\x7F]/.test(value)) return false;
  return true;
}

/**
 * Only allow safe public HTTPS raster image URLs (rejects http://, SSRF hosts,
 * javascript:/data:, and remote .svg which may carry script/entity vectors).
 */
export function isSafeBadgeImageUrl(rawUrl: unknown): rawUrl is string {
  if (typeof rawUrl !== 'string') return false;
  if (!isSafeHttpsUrl(rawUrl, 2048)) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.pathname.toLowerCase().endsWith('.svg')) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function buildBadgeReference(
  issuerPubkey: string,
  identifier: string
): Nip58BadgeReference | null {
  const normalizedIssuer = issuerPubkey.trim().toLowerCase();
  if (!isValidHex64(normalizedIssuer) || !isValidNip58Identifier(identifier)) {
    return null;
  }
  return {
    issuerPubkey: normalizedIssuer,
    identifier,
    address: `${NIP58_BADGE_DEFINITION_KIND}:${normalizedIssuer}:${identifier}`,
  };
}

export function parseBadgeAddress(value: string): Nip58BadgeReference | null {
  if (typeof value !== 'string') return null;
  const firstColon = value.indexOf(':');
  if (firstColon === -1) return null;
  const secondColon = value.indexOf(':', firstColon + 1);
  if (secondColon === -1) return null;
  const kindStr = value.slice(0, firstColon);
  const pubkey = value.slice(firstColon + 1, secondColon).toLowerCase();
  const identifier = value.slice(secondColon + 1);
  if (kindStr !== String(NIP58_BADGE_DEFINITION_KIND)) return null;
  return buildBadgeReference(pubkey, identifier);
}

export function parseBadgeDefinition(
  event: RawNip58Event,
  verifySignature: () => boolean
): Nip58BadgeDefinition | null {
  if (!event || event.kind !== NIP58_BADGE_DEFINITION_KIND) return null;
  if (!isValidHex64(event.id) || !isValidHex64(event.pubkey)) return null;
  if (!Array.isArray(event.tags) || event.tags.length > MAX_TAGS) return null;
  if (!verifySignature()) return null;

  const issuer = event.pubkey.toLowerCase();
  const dTags = event.tags.filter((t) => Array.isArray(t) && t[0] === 'd' && typeof t[1] === 'string');
  if (dTags.length !== 1) return null;
  const identifier = dTags[0][1];
  const reference = buildBadgeReference(issuer, identifier);
  if (!reference) return null;

  const rawImage = event.tags.find((t) => Array.isArray(t) && t[0] === 'image')?.[1];
  if (rawImage !== undefined && !isSafeBadgeImageUrl(rawImage)) {
    return null;
  }

  const rawThumbs = event.tags
    .filter((t) => Array.isArray(t) && t[0] === 'thumb' && typeof t[1] === 'string')
    .map((t) => t[1]);
  if (rawThumbs.some((u) => !isSafeBadgeImageUrl(u))) {
    return null;
  }

  const rawName = event.tags.find((t) => Array.isArray(t) && t[0] === 'name')?.[1];
  const rawDesc = event.tags.find((t) => Array.isArray(t) && t[0] === 'description')?.[1];

  return {
    reference,
    name: rawName ? sanitizeText(rawName, 128) : undefined,
    description: rawDesc ? sanitizeText(rawDesc, 512) : undefined,
    imageUrl: rawImage ? rawImage.trim() : undefined,
    thumbnailUrls: rawThumbs.map((u) => u.trim()),
  };
}

export function parseBadgeAward(
  event: RawNip58Event,
  verifySignature: () => boolean
): Nip58BadgeAward | null {
  if (!event || event.kind !== NIP58_BADGE_AWARD_KIND) return null;
  if (!isValidHex64(event.id) || !isValidHex64(event.pubkey)) return null;
  if (!Array.isArray(event.tags) || event.tags.length > MAX_TAGS) return null;
  if (!verifySignature()) return null;

  const issuer = event.pubkey.toLowerCase();
  const aTags = event.tags
    .filter((t) => Array.isArray(t) && t[0] === 'a' && typeof t[1] === 'string')
    .map((t) => t[1]);
  if (aTags.length !== 1) return null;

  const reference = parseBadgeAddress(aTags[0]);
  if (!reference || reference.issuerPubkey !== issuer) return null;

  const pTags = event.tags
    .filter((t) => Array.isArray(t) && t[0] === 'p' && typeof t[1] === 'string')
    .map((t) => t[1].toLowerCase());
  const recipients = [...new Set(pTags)];
  if (recipients.length === 0 || recipients.some((p) => !isValidHex64(p))) return null;

  return {
    eventId: event.id.toLowerCase(),
    reference,
    recipients,
    createdAt: Number.isFinite(event.created_at) ? event.created_at : 0,
  };
}

/**
 * Non-destructively merges a verified NIP-58 award into the user's `kind: 10008`
 * Profile Badges event, preserving EVERY existing badge and badge set from other apps.
 */
export function buildProfileBadgesDraft(params: {
  ownerPubkey: string;
  createdAt: number;
  existingTags: string[][];
  acceptedAward: Nip58BadgeAward;
}): UnsignedNostrEventDraft | null {
  const owner = params.ownerPubkey.trim().toLowerCase();
  if (!isValidHex64(owner)) return null;
  if (!params.acceptedAward.recipients.includes(owner)) return null;

  const cleanExisting = params.existingTags.filter(
    (t) => Array.isArray(t) && t.length >= 2 && t.every((el) => typeof el === 'string')
  );

  const aTag = ['a', params.acceptedAward.reference.address];
  const eTag = params.acceptedAward.relayHint
    ? ['e', params.acceptedAward.eventId, params.acceptedAward.relayHint]
    : ['e', params.acceptedAward.eventId];

  // Check if the exact (a, e) pair already exists adjacent in order
  let alreadyPresent = false;
  for (let i = 0; i < cleanExisting.length - 1; i++) {
    const cur = cleanExisting[i];
    const next = cleanExisting[i + 1];
    if (
      cur[0] === 'a' &&
      cur[1] === aTag[1] &&
      next[0] === 'e' &&
      next[1]?.toLowerCase() === params.acceptedAward.eventId.toLowerCase()
    ) {
      alreadyPresent = true;
      break;
    }
  }

  return {
    kind: NIP58_PROFILE_BADGES_KIND,
    created_at: Math.floor(params.createdAt),
    tags: alreadyPresent ? cleanExisting : [...cleanExisting, aTag, eTag],
    content: '',
  };
}

/**
 * Builds an optional, strictly anti-doxxing `kind: 1` milestone celebration note.
 * Contains ZERO GPS coordinates, ZERO polylines, ZERO geohashes, ZERO altitude ASL,
 * and ZERO location/city names.
 */
export function buildMilestoneShareNote1(params: {
  badge: WarriorBadgeDefinition;
  validatedMeters: number;
  unitSystem?: 'metric' | 'imperial';
  clientVersion?: string;
  createdAt?: number;
}): UnsignedNostrEventDraft {
  const { badge, validatedMeters, unitSystem = 'metric', clientVersion = '0.2.0' } = params;
  const distText =
    unitSystem === 'imperial'
      ? `${(validatedMeters * 0.000621371).toFixed(1)} mi`
      : `${(validatedMeters / 1000).toFixed(1)} km`;

  const sportLabel =
    badge.sport === 'pantheon'
      ? 'Multi-Sport Pantheon'
      : MOVEMENT_ACTIVITIES[badge.sport].label;
  const sportHashtag =
    badge.sport === 'pantheon'
      ? 'KratosPantheon'
      : MOVEMENT_ACTIVITIES[badge.sport].kind1301Hashtag;

  const content = [
    `⚔️ Unlocked Kratos Warrior Badge: ${badge.name} (${badge.tierLabel})`,
    `Discipline: ${sportLabel} • ${distText} forged`,
    `${badge.descriptionEn}`,
    ``,
    `#Kratos #WarriorBadges #${sportHashtag} #NostrFitness`,
  ].join('\n');

  return {
    kind: 1,
    created_at: Math.floor(params.createdAt ?? Date.now() / 1000),
    tags: [
      ['t', 'Kratos'],
      ['t', 'WarriorBadges'],
      ['t', sportHashtag],
      ['t', 'NostrFitness'],
      ['client', 'Kratos', clientVersion],
      ['kratos_badge', badge.id],
    ],
    content,
  };
}
