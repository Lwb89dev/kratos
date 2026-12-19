/**
 * Central Warrior Badges Registry for Kratos (Pure TypeScript — zero RN/NDK imports)
 *
 * 41 progressive warrior achievements across all 10 Kratos outdoor sports (4 tiers each)
 * plus 1 Supreme Omni-Sport Pantheon Titan badge.
 *
 * Every badge exposes a stable versioned NIP-58 `d` identifier (`kratos.warrior.<sport>.t<1..4>.v1`).
 * Official NIP-58 issuer private keys are NEVER embedded in the client or repository:
 * only the optional 64-char hex `KRATOS_BADGE_ISSUER_PUBKEY` is read from build config.
 */

import { MOVEMENT_ACTIVITIES, type MovementActivityType } from './activities';
import { isValidHex64 } from '../utils/security';

export type BadgeSportKey = MovementActivityType | 'pantheon';
export type BadgeTierNumber = 1 | 2 | 3 | 4 | 5;
export type BadgeTierKey =
  | 't1_initiate'
  | 't2_hoplite'
  | 't3_champion'
  | 't4_titan'
  | 't5_sovereign_titan';

export interface WarriorBadgeDefinition {
  /** Stable NIP-58 `d` identifier (also local unlock ledger primary key) */
  id: string;
  sport: BadgeSportKey;
  tier: BadgeTierNumber;
  tierKey: BadgeTierKey;
  tierLabel: string;
  name: string;
  /** Cumulative distance threshold in meters (for Pantheon: combined across >= 3 sports) */
  thresholdMeters: number;
  /** For Pantheon: minimum distinct sports with validated distance, or tier-3+ sports */
  minDistinctSports?: number;
  minTierThreeSports?: number;
  descriptionEn: string;
  descriptionIt: string;
  accentColor: string;
  tierBorderColor: string;
  icon: string;
  catalogVersion: number;
}

export const WARRIOR_BADGE_CATALOG_VERSION = 1;

export const TIER_META: Record<
  BadgeTierNumber,
  { key: BadgeTierKey; label: string; borderColor: string; metalName: string }
> = {
  1: { key: 't1_initiate', label: 'Bronze Initiate', borderColor: '#B47A42', metalName: 'Bronze' },
  2: { key: 't2_hoplite', label: 'Iron Hoplite', borderColor: '#94A3B8', metalName: 'Iron' },
  3: { key: 't3_champion', label: 'Obsidian Champion', borderColor: '#8B5CF6', metalName: 'Obsidian' },
  4: { key: 't4_titan', label: 'Ash War-Titan', borderColor: '#F59E0B', metalName: 'Mythic Gold' },
  5: { key: 't5_sovereign_titan', label: 'Pantheon Supreme', borderColor: '#C084FC', metalName: 'Pantheon' },
};

/**
 * Optional pinned 64-char lowercase hex public key of the external Kratos NIP-58 Badge Issuer.
 * Intentionally empty by default until an external issuer service is deployed (Roadstr pattern).
 * NEVER embed an issuer private key (`nsec`) in the client or repository.
 */
const RAW_ISSUER_PUBKEY = (process.env.EXPO_PUBLIC_KRATOS_BADGE_ISSUER_PUBKEY ?? '')
  .trim()
  .toLowerCase();

export const KRATOS_BADGE_ISSUER_PUBKEY: string = isValidHex64(RAW_ISSUER_PUBKEY)
  ? RAW_ISSUER_PUBKEY
  : '';

function sportBadges(
  sport: MovementActivityType,
  tiers: [
    { km: number; name: string; en: string; it: string },
    { km: number; name: string; en: string; it: string },
    { km: number; name: string; en: string; it: string },
    { km: number; name: string; en: string; it: string },
  ]
): WarriorBadgeDefinition[] {
  const cfg = MOVEMENT_ACTIVITIES[sport];
  return tiers.map((t, idx) => {
    const tierNum = (idx + 1) as 1 | 2 | 3 | 4;
    const meta = TIER_META[tierNum];
    return {
      id: `kratos.warrior.${sport}.t${tierNum}.v${WARRIOR_BADGE_CATALOG_VERSION}`,
      sport,
      tier: tierNum,
      tierKey: meta.key,
      tierLabel: meta.label,
      name: t.name,
      thresholdMeters: t.km * 1000,
      descriptionEn: t.en,
      descriptionIt: t.it,
      accentColor: cfg.accentColor,
      tierBorderColor: meta.borderColor,
      icon: cfg.icon,
      catalogVersion: WARRIOR_BADGE_CATALOG_VERSION,
    };
  });
}

export const WARRIOR_BADGES: WarriorBadgeDefinition[] = [
  ...sportBadges('running', [
    {
      km: 25,
      name: 'Swift Greave',
      en: '25 km forged on the run. The stride awakens.',
      it: '25 km forgiati di corsa. Il passo si risveglia.',
    },
    {
      km: 150,
      name: 'Track Hoplite',
      en: '150 km of relentless pace. Discipline hardened in iron.',
      it: '150 km di ritmo instancabile. Disciplina temprata nel ferro.',
    },
    {
      km: 600,
      name: 'Storm Strider',
      en: '600 km through wind and lightning. Few hold this tempo.',
      it: '600 km tra vento e fulmini. Pochi reggono questo passo.',
    },
    {
      km: 2000,
      name: 'Titan of Velocity',
      en: '2,000 km carved into ash and thunder. Unstoppable velocity.',
      it: '2.000 km incisi nella cenere e nel tuono. Velocità inarrestabile.',
    },
  ]),
  ...sportBadges('marathon', [
    {
      km: 42,
      name: 'First Torch',
      en: '42 km of endurance running. The sacred flame is lit.',
      it: '42 km di fondo. La fiamma sacra è accesa.',
    },
    {
      km: 250,
      name: 'Pheidippides',
      en: '250 km across long horizons. Built to outlast the distance.',
      it: '250 km su lunghi orizzonti. Forgiato per battere la distanza.',
    },
    {
      km: 1000,
      name: 'Eternal Flame',
      en: '1,000 km of endurance mastery. The torch never fades.',
      it: '1.000 km di dominio sul fondo. La torcia non si spegne mai.',
    },
    {
      km: 3000,
      name: 'Endurance Titan',
      en: '3,000 km of mythic stamina. Distance yields to your will.',
      it: '3.000 km di resistenza mitica. La distanza si piega alla tua volontà.',
    },
  ]),
  ...sportBadges('trail_running', [
    {
      km: 25,
      name: 'Crag Stepper',
      en: '25 km off the pavement. Dirt and granite know your stride.',
      it: '25 km fuori dall’asfalto. Terra e granito conoscono il tuo passo.',
    },
    {
      km: 150,
      name: 'Ridge Scout',
      en: '150 km over wild ridges. Steep climbs sharpen your edge.',
      it: '150 km su creste selvagge. Le salite affilano la tua tempra.',
    },
    {
      km: 500,
      name: 'Wilds Champion',
      en: '500 km through mountain storms. Sovereign of the high trail.',
      it: '500 km tra tempeste di montagna. Sovrano dei sentieri d’alta quota.',
    },
    {
      km: 1500,
      name: 'Mountain War-Titan',
      en: '1,500 km on raw mountain terrain. The peaks bow beneath you.',
      it: '1.500 km su terreno alpino puro. Le vette si inchinano al tuo passaggio.',
    },
  ]),
  ...sportBadges('cycling', [
    {
      km: 100,
      name: 'Bronze Spoke',
      en: '100 km on open tarmac. First century forged on two wheels.',
      it: '100 km su asfalto aperto. Il primo centinaio forgiato su due ruote.',
    },
    {
      km: 600,
      name: 'Iron Peloton',
      en: '600 km cutting through headwinds. Relentless cadence.',
      it: '600 km fendendo il vento contrario. Cadenza implacabile.',
    },
    {
      km: 2500,
      name: 'Asphalt Vanguard',
      en: '2,500 km of road warfare. Command the climbs and descents.',
      it: '2.500 km di battaglia su strada. Domina salite e discese.',
    },
    {
      km: 10000,
      name: 'Chariot War-Titan',
      en: '10,000 km on the road. A war-chariot forged in obsidian.',
      it: '10.000 km su strada. Un carro da guerra forgiato nell’ossidiana.',
    },
  ]),
  ...sportBadges('gravel', [
    {
      km: 75,
      name: 'Dust Compass',
      en: '75 km beyond the paved line. Dust and grit mark the start.',
      it: '75 km oltre l’asfalto. Polvere e ghiaia segnano l’inizio.',
    },
    {
      km: 450,
      name: 'Backroad Raider',
      en: '450 km on untamed gravel. No map needed where wheels bite.',
      it: '450 km su sterrati selvaggi. Nessuna mappa dove le ruote mordono.',
    },
    {
      km: 1800,
      name: 'Nomad Champion',
      en: '1,800 km across forgotten tracks. Built for endless dust.',
      it: '1.800 km su piste dimenticate. Nato per la polvere infinita.',
    },
    {
      km: 6000,
      name: 'Duststorm Titan',
      en: '6,000 km of pure gravel conquest. Unbroken on any surface.',
      it: '6.000 km di conquista gravel. Indomabile su ogni terreno.',
    },
  ]),
  ...sportBadges('mtb', [
    {
      km: 50,
      name: 'Spiked Fork',
      en: '50 km over roots and stone. First blood on the singletrack.',
      it: '50 km tra radici e rocce. Prima prova sul singletrack.',
    },
    {
      km: 300,
      name: 'Iron Berserker',
      en: '300 km of rock gardens and drops. Gravity is your ally.',
      it: '300 km tra rock garden e drop. La gravità è tua alleata.',
    },
    {
      km: 1200,
      name: 'Gravity Warlord',
      en: '1,200 km of brutal trails. Fearless through every descent.',
      it: '1.200 km di sentieri brutali. Impavido in ogni discesa.',
    },
    {
      km: 4000,
      name: 'Crag-Breaker Titan',
      en: '4,000 km shattering mountain trails. Absolute off-road dominance.',
      it: '4.000 km a spezzare sentieri di montagna. Dominio assoluto off-road.',
    },
  ]),
  ...sportBadges('hiking', [
    {
      km: 25,
      name: 'Cairn Walker',
      en: '25 km along mountain paths. Follow the stone cairns upward.',
      it: '25 km lungo sentieri alpini. Segui gli ometti di pietra verso l’alto.',
    },
    {
      km: 125,
      name: 'Highland Warden',
      en: '125 km across alpine passes. Steady breath, iron legs.',
      it: '125 km attraverso passi alpini. Respiro saldo, gambe di ferro.',
    },
    {
      km: 450,
      name: 'Summit Champion',
      en: '450 km conquering high ridges. Above the treeline you belong.',
      it: '450 km alla conquista delle creste. Oltre il limite dei boschi è casa tua.',
    },
    {
      km: 1500,
      name: 'Peak War-Titan',
      en: '1,500 km of alpine mastery. Plant your staff above the clouds.',
      it: '1.500 km di maestria alpina. Pianta il bastone sopra le nuvole.',
    },
  ]),
  ...sportBadges('walking', [
    {
      km: 25,
      name: 'Stone Lantern',
      en: '25 km of steady stride. Every epic march begins with one step.',
      it: '25 km di passo costante. Ogni grande marcia inizia dal primo passo.',
    },
    {
      km: 150,
      name: 'Road Warden',
      en: '150 km walked through dusk and dawn. Unshaken consistency.',
      it: '150 km camminati tra alba e crepuscolo. Costanza incrollabile.',
    },
    {
      km: 600,
      name: 'Iron Pilgrim',
      en: '600 km on the endless road. Quiet strength forged daily.',
      it: '600 km sulla strada infinita. Forza silenziosa forgiata ogni giorno.',
    },
    {
      km: 2500,
      name: 'Wayfarer Titan',
      en: '2,500 km walked across seasons. An unstoppable living monument.',
      it: '2.500 km camminati attraverso le stagioni. Un monumento vivente inarrestabile.',
    },
  ]),
  ...sportBadges('nordic_skiing', [
    {
      km: 25,
      name: 'Frost Glide',
      en: '25 km across frozen tracks. Crisp breath, sharp glide.',
      it: '25 km su piste ghiacciate. Respiro limpido, scivolata netta.',
    },
    {
      km: 150,
      name: 'Boreal Raider',
      en: '150 km through winter forests. Cold only fuels your engine.',
      it: '150 km tra foreste invernali. Il gelo alimenta il tuo motore.',
    },
    {
      km: 500,
      name: 'Blizzard Champion',
      en: '500 km carving through frost. Sovereign of the Nordic loop.',
      it: '500 km intagliando il ghiaccio. Sovrano dell’anello nordico.',
    },
    {
      km: 1500,
      name: 'Frost War-Titan',
      en: '1,500 km of boreal dominance. Winter itself gives way.',
      it: '1.500 km di dominio boreale. Persino l’inverno cede il passo.',
    },
  ]),
  ...sportBadges('ski_touring', [
    {
      km: 20,
      name: 'Skin Ascent',
      en: '20 km earning every turn. Climb under your own power.',
      it: '20 km guadagnandoti ogni curva. Sali con le tue sole forze.',
    },
    {
      km: 100,
      name: 'Glacier Scout',
      en: '100 km through steep couloirs. Forged in snow and altitude.',
      it: '100 km tra canali ripidi. Forgiato nella neve e nell’alta quota.',
    },
    {
      km: 350,
      name: 'Alpine Warlord',
      en: '350 km of ski mountaineering. Master of white summits.',
      it: '350 km di scialpinismo. Padrone delle vette bianche.',
    },
    {
      km: 1000,
      name: 'Glacier War-Titan',
      en: '1,000 km across glacial faces. Legend of the high alpine.',
      it: '1.000 km su pareti glaciali. Leggenda dell’alta montagna.',
    },
  ]),
  {
    id: `kratos.warrior.pantheon.t5.v${WARRIOR_BADGE_CATALOG_VERSION}`,
    sport: 'pantheon',
    tier: 5,
    tierKey: 't5_sovereign_titan',
    tierLabel: TIER_META[5].label,
    name: 'Sovereign Titan',
    thresholdMeters: 5_000_000, // 5,000 km combined across >= 3 sports (or 3+ sports at Tier III+)
    minDistinctSports: 3,
    minTierThreeSports: 3,
    descriptionEn:
      '5,000+ km across 3+ disciplines or 3 sports forged to Champion. Supreme War-Titan of the Kratos Arena.',
    descriptionIt:
      '5.000+ km su almeno 3 sport oppure 3 sport portati a livello Champion. Titano Supremo dell’Arena Kratos.',
    accentColor: '#8B5CF6',
    tierBorderColor: TIER_META[5].borderColor,
    icon: 'shield-outline',
    catalogVersion: WARRIOR_BADGE_CATALOG_VERSION,
  },
];

export const WARRIOR_BADGE_BY_ID: Record<string, WarriorBadgeDefinition> = Object.fromEntries(
  WARRIOR_BADGES.map((b) => [b.id, b])
);

export function getBadgesForSport(sport: BadgeSportKey): WarriorBadgeDefinition[] {
  return WARRIOR_BADGES.filter((b) => b.sport === sport).sort((a, b) => a.tier - b.tier);
}

export function getBadgeDescription(
  badge: WarriorBadgeDefinition,
  languageCode: string = 'en'
): string {
  return languageCode.toLowerCase().startsWith('it')
    ? badge.descriptionIt
    : badge.descriptionEn;
}
