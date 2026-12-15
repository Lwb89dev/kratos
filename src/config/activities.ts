/**
 * Central Movement Sport Registry for Kratos
 *
 * Single source of truth for all GPS-tracked movement activities:
 * - GPS filtering thresholds (accuracy, max speed, teleport, min jitter distance)
 * - Primary display metric (pace vs speed vs elevation)
 * - Split interval (1 km for foot/nordic, 5 km for cycling disciplines)
 * - MET calorie estimation coefficient
 * - NIP-101e (Kind 1301) exercise & hashtag mapping
 */

export type MovementActivityType =
  | 'running'
  | 'marathon'
  | 'trail_running'
  | 'cycling'
  | 'gravel'
  | 'mtb'
  | 'hiking'
  | 'walking'
  | 'nordic_skiing'
  | 'ski_touring';

export type PrimaryMetricMode = 'pace' | 'speed';

export interface ActivityGpsThresholds {
  maxAccuracy: number; // meters
  maxSpeed: number; // m/s
  maxTeleport: number; // meters between consecutive points
  minDistance: number; // meters (jitter filter)
  timeIntervalMs: number; // AOSP LocationManager minTimeMs
  distanceIntervalM: number; // AOSP LocationManager minDistanceM
}

export interface RaceDistancePreset {
  id: string;
  label: string;
  meters: number;
}

export interface MovementActivityConfig {
  id: MovementActivityType;
  label: string;
  shortLabel: string;
  category: 'foot' | 'bike' | 'snow';
  icon: string; // Ionicons name
  accentColor: string;
  primaryMetric: PrimaryMetricMode;
  emphasizeElevation: boolean;
  splitIntervalMeters: number;
  met: number;
  kind1301Exercise: string;
  kind1301Hashtag: string;
  kind1301Title: string;
  gps: ActivityGpsThresholds;
  presets?: RaceDistancePreset[];
}

export const MOVEMENT_ACTIVITIES: Record<MovementActivityType, MovementActivityConfig> = {
  running: {
    id: 'running',
    label: 'Running',
    shortLabel: 'Run',
    category: 'foot',
    icon: 'walk-outline',
    accentColor: '#A855F7',
    primaryMetric: 'pace',
    emphasizeElevation: false,
    splitIntervalMeters: 1000,
    met: 9.8,
    kind1301Exercise: 'running',
    kind1301Hashtag: 'Running',
    kind1301Title: 'Running Workout',
    gps: {
      maxAccuracy: 80,
      maxSpeed: 15, // ~54 km/h
      maxTeleport: 150,
      minDistance: 0.5,
      timeIntervalMs: 2000,
      distanceIntervalM: 2,
    },
    presets: [
      { id: '5k', label: '5K', meters: 5000 },
      { id: '10k', label: '10K', meters: 10000 },
      { id: 'half', label: 'Half (21.1K)', meters: 21097 },
      { id: 'marathon', label: 'Marathon (42.2K)', meters: 42195 },
    ],
  },
  marathon: {
    id: 'marathon',
    label: 'Fondo / Marathon',
    shortLabel: 'Marathon',
    category: 'foot',
    icon: 'trophy-outline',
    accentColor: '#FFB347',
    primaryMetric: 'pace',
    emphasizeElevation: false,
    splitIntervalMeters: 1000,
    met: 10.5,
    kind1301Exercise: 'marathon',
    kind1301Hashtag: 'Marathon',
    kind1301Title: 'Marathon / Endurance Run',
    gps: {
      maxAccuracy: 80,
      maxSpeed: 15,
      maxTeleport: 150,
      minDistance: 0.5,
      timeIntervalMs: 2500,
      distanceIntervalM: 3,
    },
    presets: [
      { id: 'half', label: 'Half (21.1K)', meters: 21097 },
      { id: '30k', label: 'Long Run (30K)', meters: 30000 },
      { id: 'marathon', label: 'Marathon (42.2K)', meters: 42195 },
      { id: 'ultra_50k', label: 'Ultra (50K)', meters: 50000 },
    ],
  },
  trail_running: {
    id: 'trail_running',
    label: 'Trail Running',
    shortLabel: 'Trail',
    category: 'foot',
    icon: 'trail-sign-outline',
    accentColor: '#F59E0B',
    primaryMetric: 'pace',
    emphasizeElevation: true,
    splitIntervalMeters: 1000,
    met: 11.0,
    kind1301Exercise: 'trail_running',
    kind1301Hashtag: 'TrailRunning',
    kind1301Title: 'Trail Running Workout',
    gps: {
      maxAccuracy: 95, // Forest/mountain canopy tolerance
      maxSpeed: 15,
      maxTeleport: 160,
      minDistance: 0.5,
      timeIntervalMs: 2000,
      distanceIntervalM: 2,
    },
  },
  cycling: {
    id: 'cycling',
    label: 'Road Cycling',
    shortLabel: 'Cycling',
    category: 'bike',
    icon: 'bicycle-outline',
    accentColor: '#FF7B00',
    primaryMetric: 'speed',
    emphasizeElevation: true,
    splitIntervalMeters: 5000,
    met: 8.5,
    kind1301Exercise: 'cycling',
    kind1301Hashtag: 'Cycling',
    kind1301Title: 'Road Cycling Ride',
    gps: {
      maxAccuracy: 100,
      maxSpeed: 36, // ~130 km/h alpine descent safety ceiling
      maxTeleport: 250,
      minDistance: 1.5,
      timeIntervalMs: 2000,
      distanceIntervalM: 5,
    },
  },
  gravel: {
    id: 'gravel',
    label: 'Gravel',
    shortLabel: 'Gravel',
    category: 'bike',
    icon: 'compass-outline',
    accentColor: '#EA8C2A',
    primaryMetric: 'speed',
    emphasizeElevation: true,
    splitIntervalMeters: 5000,
    met: 8.8,
    kind1301Exercise: 'gravel',
    kind1301Hashtag: 'Gravel',
    kind1301Title: 'Gravel Ride',
    gps: {
      maxAccuracy: 100,
      maxSpeed: 30, // ~108 km/h
      maxTeleport: 220,
      minDistance: 1.0,
      timeIntervalMs: 2000,
      distanceIntervalM: 4,
    },
  },
  mtb: {
    id: 'mtb',
    label: 'MTB',
    shortLabel: 'MTB',
    category: 'bike',
    icon: 'bicycle-outline',
    accentColor: '#D97706',
    primaryMetric: 'speed',
    emphasizeElevation: true,
    splitIntervalMeters: 5000,
    met: 9.0,
    kind1301Exercise: 'mtb',
    kind1301Hashtag: 'MTB',
    kind1301Title: 'Mountain Bike Ride',
    gps: {
      maxAccuracy: 100,
      maxSpeed: 28, // ~100 km/h
      maxTeleport: 200,
      minDistance: 1.0,
      timeIntervalMs: 2000,
      distanceIntervalM: 3,
    },
  },
  hiking: {
    id: 'hiking',
    label: 'Hiking / Trekking',
    shortLabel: 'Hiking',
    category: 'foot',
    icon: 'footsteps-outline',
    accentColor: '#F5B041',
    primaryMetric: 'pace',
    emphasizeElevation: true,
    splitIntervalMeters: 1000,
    met: 6.0,
    kind1301Exercise: 'hiking',
    kind1301Hashtag: 'Hiking',
    kind1301Title: 'Hiking Workout',
    gps: {
      maxAccuracy: 100,
      maxSpeed: 12,
      maxTeleport: 150,
      minDistance: 0.8,
      timeIntervalMs: 3000,
      distanceIntervalM: 3,
    },
  },
  walking: {
    id: 'walking',
    label: 'Walking',
    shortLabel: 'Walk',
    category: 'foot',
    icon: 'walk-outline',
    accentColor: '#CC7A33',
    primaryMetric: 'pace',
    emphasizeElevation: false,
    splitIntervalMeters: 1000,
    met: 3.8,
    kind1301Exercise: 'walking',
    kind1301Hashtag: 'Walking',
    kind1301Title: 'Walking Workout',
    gps: {
      maxAccuracy: 100,
      maxSpeed: 10,
      maxTeleport: 150,
      minDistance: 0.5,
      timeIntervalMs: 3000,
      distanceIntervalM: 2,
    },
  },
  nordic_skiing: {
    id: 'nordic_skiing',
    label: 'Nordic Skiing',
    shortLabel: 'Nordic Ski',
    category: 'snow',
    icon: 'snow-outline',
    accentColor: '#38BDF8',
    primaryMetric: 'speed',
    emphasizeElevation: true,
    splitIntervalMeters: 1000,
    met: 9.0,
    kind1301Exercise: 'nordic_skiing',
    kind1301Hashtag: 'NordicSkiing',
    kind1301Title: 'Nordic Skiing Session',
    gps: {
      maxAccuracy: 95,
      maxSpeed: 24, // ~86 km/h
      maxTeleport: 180,
      minDistance: 1.0,
      timeIntervalMs: 2000,
      distanceIntervalM: 3,
    },
  },
  ski_touring: {
    id: 'ski_touring',
    label: 'Ski Touring',
    shortLabel: 'Skialp',
    category: 'snow',
    icon: 'analytics-outline',
    accentColor: '#60A5FA',
    primaryMetric: 'speed',
    emphasizeElevation: true,
    splitIntervalMeters: 1000,
    met: 10.0,
    kind1301Exercise: 'ski_touring',
    kind1301Hashtag: 'SkiTouring',
    kind1301Title: 'Ski Touring Session',
    gps: {
      maxAccuracy: 100,
      maxSpeed: 32, // alpine descent
      maxTeleport: 220,
      minDistance: 1.0,
      timeIntervalMs: 2000,
      distanceIntervalM: 3,
    },
  },
};

export const MOVEMENT_ACTIVITY_LIST: MovementActivityConfig[] = [
  MOVEMENT_ACTIVITIES.running,
  MOVEMENT_ACTIVITIES.marathon,
  MOVEMENT_ACTIVITIES.trail_running,
  MOVEMENT_ACTIVITIES.cycling,
  MOVEMENT_ACTIVITIES.gravel,
  MOVEMENT_ACTIVITIES.mtb,
  MOVEMENT_ACTIVITIES.hiking,
  MOVEMENT_ACTIVITIES.walking,
  MOVEMENT_ACTIVITIES.nordic_skiing,
  MOVEMENT_ACTIVITIES.ski_touring,
];

export const MOVEMENT_ACTIVITY_IDS = new Set<string>(Object.keys(MOVEMENT_ACTIVITIES));

const ALIAS_MAP: Record<string, MovementActivityType> = {
  run: 'running',
  running: 'running',
  jog: 'running',
  jogging: 'running',
  marathon: 'marathon',
  half_marathon: 'marathon',
  fondo: 'marathon',
  long_run: 'marathon',
  endurance: 'marathon',
  ultra: 'marathon',
  trail: 'trail_running',
  trail_run: 'trail_running',
  trail_running: 'trail_running',
  trailrunning: 'trail_running',
  cycle: 'cycling',
  cycling: 'cycling',
  bike: 'cycling',
  biking: 'cycling',
  road_cycling: 'cycling',
  ride: 'cycling',
  gravel: 'gravel',
  gravel_cycling: 'gravel',
  mtb: 'mtb',
  mountain_bike: 'mtb',
  mountain_biking: 'mtb',
  hike: 'hiking',
  hiking: 'hiking',
  trek: 'hiking',
  trekking: 'hiking',
  walk: 'walking',
  walking: 'walking',
  nordic_ski: 'nordic_skiing',
  nordic_skiing: 'nordic_skiing',
  cross_country_skiing: 'nordic_skiing',
  xc_skiing: 'nordic_skiing',
  sci_di_fondo: 'nordic_skiing',
  ski_touring: 'ski_touring',
  skialp: 'ski_touring',
  skimo: 'ski_touring',
  backcountry_skiing: 'ski_touring',
};

export function normalizeMovementActivityType(raw?: string | null): MovementActivityType | null {
  if (!raw) return null;
  const key = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  return ALIAS_MAP[key] ?? null;
}

export function getActivityConfig(type?: string | null): MovementActivityConfig {
  const normalized = normalizeMovementActivityType(type);
  return MOVEMENT_ACTIVITIES[normalized ?? 'running'];
}

export function isMovementActivity(type?: string | null): boolean {
  return normalizeMovementActivityType(type) !== null;
}

export function formatSpeedValue(speedKmh: number, unitSystem: 'metric' | 'imperial' = 'metric'): string {
  if (!Number.isFinite(speedKmh) || speedKmh <= 0) return '0.0';
  const val = unitSystem === 'imperial' ? speedKmh * 0.621371 : speedKmh;
  return val.toFixed(1);
}

export function formatPaceValue(secondsPerKm: number, unitSystem: 'metric' | 'imperial' = 'metric'): string {
  if (!Number.isFinite(secondsPerKm) || secondsPerKm <= 0 || secondsPerKm > 3600) {
    return '--:--';
  }
  const adjusted = unitSystem === 'imperial' ? secondsPerKm * 1.60934 : secondsPerKm;
  const mins = Math.floor(adjusted / 60);
  const secs = Math.floor(adjusted % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
