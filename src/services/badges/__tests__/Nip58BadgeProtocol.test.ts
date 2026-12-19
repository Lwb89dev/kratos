import { WARRIOR_BADGE_BY_ID } from '../../../config/warriorBadges';
import {
  NIP58_BADGE_AWARD_KIND,
  NIP58_BADGE_DEFINITION_KIND,
  NIP58_PROFILE_BADGES_KIND,
  buildBadgeReference,
  buildMilestoneShareNote1,
  buildProfileBadgesDraft,
  parseBadgeAward,
  parseBadgeDefinition,
} from '../Nip58BadgeProtocol';

const ISSUER = '1'.repeat(64);
const USER = '2'.repeat(64);
const OTHER_ISSUER = '3'.repeat(64);
const EVENT_ID = 'a'.repeat(64);

describe('Nip58BadgeProtocol security & interoperability', () => {
  test('parseBadgeDefinition accepts signed HTTPS raster definitions and sanitizes bidi chars', () => {
    const def = parseBadgeDefinition(
      {
        id: EVENT_ID,
        pubkey: ISSUER,
        kind: NIP58_BADGE_DEFINITION_KIND,
        created_at: 1_700_000_000,
        tags: [
          ['d', 'kratos.warrior.walking.t4.v1'],
          ['name', 'Wayfarer \u202ETitan'],
          ['description', '2,500 km walked'],
          ['image', 'https://cdn.example.com/badges/walking_t4.png', '1024x1024'],
          ['thumb', 'https://cdn.example.com/badges/walking_t4_256.png', '256x256'],
        ],
      },
      () => true
    );

    expect(def).not.toBeNull();
    expect(def?.reference.address).toBe(`30009:${ISSUER}:kratos.warrior.walking.t4.v1`);
    expect(def?.name).toBe('Wayfarer Titan');
    expect(def?.imageUrl).toBe('https://cdn.example.com/badges/walking_t4.png');
  });

  test('parseBadgeDefinition rejects invalid signature, SSRF/http URLs, and remote SVG images', () => {
    // Bad signature
    expect(
      parseBadgeDefinition(
        {
          id: EVENT_ID,
          pubkey: ISSUER,
          kind: NIP58_BADGE_DEFINITION_KIND,
          created_at: 1_700_000_000,
          tags: [
            ['d', 'kratos.warrior.running.t1.v1'],
            ['image', 'https://cdn.example.com/badge.png'],
          ],
        },
        () => false
      )
    ).toBeNull();

    // Private SSRF host
    expect(
      parseBadgeDefinition(
        {
          id: EVENT_ID,
          pubkey: ISSUER,
          kind: NIP58_BADGE_DEFINITION_KIND,
          created_at: 1_700_000_000,
          tags: [
            ['d', 'kratos.warrior.running.t1.v1'],
            ['image', 'https://192.168.1.10/badge.png'],
          ],
        },
        () => true
      )
    ).toBeNull();

    // Remote SVG rejected (XSS/entity risk)
    expect(
      parseBadgeDefinition(
        {
          id: EVENT_ID,
          pubkey: ISSUER,
          kind: NIP58_BADGE_DEFINITION_KIND,
          created_at: 1_700_000_000,
          tags: [
            ['d', 'kratos.warrior.running.t1.v1'],
            ['image', 'https://cdn.example.com/badge.svg'],
          ],
        },
        () => true
      )
    ).toBeNull();
  });

  test('parseBadgeAward enforces matching issuer pubkey in `a` tag', () => {
    // Spoofed award: signed by OTHER_ISSUER claiming ISSUER's badge
    expect(
      parseBadgeAward(
        {
          id: EVENT_ID,
          pubkey: OTHER_ISSUER,
          kind: NIP58_BADGE_AWARD_KIND,
          created_at: 1_700_000_000,
          tags: [
            ['a', `30009:${ISSUER}:kratos.warrior.running.t1.v1`],
            ['p', USER],
          ],
        },
        () => true
      )
    ).toBeNull();

    const valid = parseBadgeAward(
      {
        id: EVENT_ID,
        pubkey: ISSUER,
        kind: NIP58_BADGE_AWARD_KIND,
        created_at: 1_700_000_000,
        tags: [
          ['a', `30009:${ISSUER}:kratos.warrior.running.t1.v1`],
          ['p', USER],
        ],
      },
      () => true
    );
    expect(valid).not.toBeNull();
    expect(valid?.recipients).toEqual([USER]);
  });

  test('buildProfileBadgesDraft preserves existing badges from other apps and avoids duplicates', () => {
    const ref = buildBadgeReference(ISSUER, 'kratos.warrior.walking.t4.v1')!;
    const award = {
      eventId: EVENT_ID,
      reference: ref,
      recipients: [USER],
      createdAt: 1_700_000_000,
    };

    const existingTags = [
      ['a', `30009:${OTHER_ISSUER}:roadstr.journey.ignition.v1`],
      ['e', 'f'.repeat(64)],
    ];

    const draft = buildProfileBadgesDraft({
      ownerPubkey: USER,
      createdAt: 1_700_000_100,
      existingTags,
      acceptedAward: award,
    });

    expect(draft).not.toBeNull();
    expect(draft?.kind).toBe(NIP58_PROFILE_BADGES_KIND);
    expect(draft?.tags).toEqual([
      ...existingTags,
      ['a', ref.address],
      ['e', EVENT_ID],
    ]);

    // Adding the same award again is idempotent (no duplicate pair)
    const dedupDraft = buildProfileBadgesDraft({
      ownerPubkey: USER,
      createdAt: 1_700_000_200,
      existingTags: draft!.tags,
      acceptedAward: award,
    });
    expect(dedupDraft?.tags).toEqual(draft?.tags);
  });

  test('buildMilestoneShareNote1 emits zero GPS coordinates, routes, or geohashes', () => {
    const badge = WARRIOR_BADGE_BY_ID['kratos.warrior.walking.t4.v1'];
    const note = buildMilestoneShareNote1({
      badge,
      validatedMeters: 2_512_400,
      unitSystem: 'metric',
      clientVersion: '0.2.0',
      createdAt: 1_700_000_000,
    });

    expect(note.kind).toBe(1);
    expect(note.content).toContain('Wayfarer Titan');
    expect(note.content).toContain('2512.4 km');
    const tagKeys = note.tags.map((t) => t[0]);
    expect(tagKeys).not.toContain('g');
    expect(tagKeys).not.toContain('polyline');
    expect(tagKeys).not.toContain('bounds');
    expect(tagKeys).not.toContain('location');
  });
});
