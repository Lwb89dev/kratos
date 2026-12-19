/**
 * Bundled Warrior Badge Artwork Registry (React Native Metro static requires)
 *
 * Maps NIP-58 badge IDs to bundled 512x512 stripped artwork assets.
 * Badges without a bundled raster yet return `null`, causing WarriorBadgeArtwork
 * to render a crisp tier-styled heraldic shield emblem fallback.
 */

import type { ImageSourcePropType } from 'react-native';

export const WARRIOR_BADGE_ASSETS: Partial<Record<string, ImageSourcePropType>> = {
  // Walking (complete T1 -> T4 progression)
  'kratos.warrior.walking.t1.v1': require('../../assets/images/badges/walking/t1_initiate.jpg'),
  'kratos.warrior.walking.t2.v1': require('../../assets/images/badges/walking/t2_hoplite.jpg'),
  'kratos.warrior.walking.t3.v1': require('../../assets/images/badges/walking/t3_champion.jpg'),
  'kratos.warrior.walking.t4.v1': require('../../assets/images/badges/walking/t4_titan.jpg'),

  // Running (complete T1 -> T4 progression)
  'kratos.warrior.running.t1.v1': require('../../assets/images/badges/running/t1_initiate.jpg'),
  'kratos.warrior.running.t2.v1': require('../../assets/images/badges/running/t2_hoplite.jpg'),
  'kratos.warrior.running.t3.v1': require('../../assets/images/badges/running/t3_champion.jpg'),
  'kratos.warrior.running.t4.v1': require('../../assets/images/badges/running/t4_titan.jpg'),

  // Trail Running (complete T1 -> T4 progression)
  'kratos.warrior.trail_running.t1.v1': require('../../assets/images/badges/trail_running/t1_initiate.jpg'),
  'kratos.warrior.trail_running.t2.v1': require('../../assets/images/badges/trail_running/t2_hoplite.jpg'),
  'kratos.warrior.trail_running.t3.v1': require('../../assets/images/badges/trail_running/t3_champion.jpg'),
  'kratos.warrior.trail_running.t4.v1': require('../../assets/images/badges/trail_running/t4_titan.jpg'),

  // Fondo / Marathon (complete T1 -> T4 progression)
  'kratos.warrior.marathon.t1.v1': require('../../assets/images/badges/marathon/t1_initiate.jpg'),
  'kratos.warrior.marathon.t2.v1': require('../../assets/images/badges/marathon/t2_hoplite.jpg'),
  'kratos.warrior.marathon.t3.v1': require('../../assets/images/badges/marathon/t3_champion.jpg'),
  'kratos.warrior.marathon.t4.v1': require('../../assets/images/badges/marathon/t4_titan.jpg'),

  // Hiking (complete T1 -> T4 progression)
  'kratos.warrior.hiking.t1.v1': require('../../assets/images/badges/hiking/t1_initiate.jpg'),
  'kratos.warrior.hiking.t2.v1': require('../../assets/images/badges/hiking/t2_hoplite.jpg'),
  'kratos.warrior.hiking.t3.v1': require('../../assets/images/badges/hiking/t3_champion.jpg'),
  'kratos.warrior.hiking.t4.v1': require('../../assets/images/badges/hiking/t4_titan.jpg'),

  // Road Cycling (complete T1 -> T4 progression)
  'kratos.warrior.cycling.t1.v1': require('../../assets/images/badges/cycling/t1_initiate.jpg'),
  'kratos.warrior.cycling.t2.v1': require('../../assets/images/badges/cycling/t2_hoplite.jpg'),
  'kratos.warrior.cycling.t3.v1': require('../../assets/images/badges/cycling/t3_champion.jpg'),
  'kratos.warrior.cycling.t4.v1': require('../../assets/images/badges/cycling/t4_titan.jpg'),

  // Gravel (complete T1 -> T4 progression)
  'kratos.warrior.gravel.t1.v1': require('../../assets/images/badges/gravel/t1_initiate.jpg'),
  'kratos.warrior.gravel.t2.v1': require('../../assets/images/badges/gravel/t2_hoplite.jpg'),
  'kratos.warrior.gravel.t3.v1': require('../../assets/images/badges/gravel/t3_champion.jpg'),
  'kratos.warrior.gravel.t4.v1': require('../../assets/images/badges/gravel/t4_titan.jpg'),

  // MTB (complete T1 -> T4 progression)
  'kratos.warrior.mtb.t1.v1': require('../../assets/images/badges/mtb/t1_initiate.jpg'),
  'kratos.warrior.mtb.t2.v1': require('../../assets/images/badges/mtb/t2_hoplite.jpg'),
  'kratos.warrior.mtb.t3.v1': require('../../assets/images/badges/mtb/t3_champion.jpg'),
  'kratos.warrior.mtb.t4.v1': require('../../assets/images/badges/mtb/t4_titan.jpg'),

  // Nordic Skiing (complete T1 -> T4 progression)
  'kratos.warrior.nordic_skiing.t1.v1': require('../../assets/images/badges/nordic_skiing/t1_initiate.jpg'),
  'kratos.warrior.nordic_skiing.t2.v1': require('../../assets/images/badges/nordic_skiing/t2_hoplite.jpg'),
  'kratos.warrior.nordic_skiing.t3.v1': require('../../assets/images/badges/nordic_skiing/t3_champion.jpg'),
  'kratos.warrior.nordic_skiing.t4.v1': require('../../assets/images/badges/nordic_skiing/t4_titan.jpg'),

  // Ski Touring / Skialp (complete T1 -> T4 progression)
  'kratos.warrior.ski_touring.t1.v1': require('../../assets/images/badges/ski_touring/t1_initiate.jpg'),
  'kratos.warrior.ski_touring.t2.v1': require('../../assets/images/badges/ski_touring/t2_hoplite.jpg'),
  'kratos.warrior.ski_touring.t3.v1': require('../../assets/images/badges/ski_touring/t3_champion.jpg'),
  'kratos.warrior.ski_touring.t4.v1': require('../../assets/images/badges/ski_touring/t4_titan.jpg'),

  // Pantheon Supreme Omni-Sport Master Badge (Tier V)
  'kratos.warrior.pantheon.t5.v1': require('../../assets/images/badges/pantheon/t5_sovereign_titan.jpg'),
};

export function getWarriorBadgeAsset(badgeId: string): ImageSourcePropType | null {
  return WARRIOR_BADGE_ASSETS[badgeId] ?? null;
}
