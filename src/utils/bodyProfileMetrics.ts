/**
 * bodyProfileMetrics - Pure, deterministic on-device biometric profiling & calorie math.
 *
 * PRIVACY INVARIANT:
 * This module computes personal physiological indices strictly on-device from
 * weight, height, age, and biological sex ('male' | 'female'). None of these
 * fields or derived indices may ever be serialized to Nostr events, NIP-44
 * relay backups, or any remote endpoint.
 */

export type BiologicalSex = 'male' | 'female';

export interface LocalBodyProfileInput {
  weightKg: number;
  heightCm: number;
  ageYears: number;
  sex: BiologicalSex;
}

export interface LocalBodyProfile extends LocalBodyProfileInput {
  updatedAt: number;
}

export type BmiCategory =
  | 'underweight'
  | 'normal'
  | 'overweight'
  | 'obese_1'
  | 'obese_2'
  | 'obese_3';

export interface HeartRateZone {
  zone: 1 | 2 | 3 | 4 | 5;
  name: string;
  minPct: number;
  maxPct: number;
  minBpm: number;
  maxBpm: number;
}

export interface TdeeBands {
  sedentary: number; // x1.2
  light: number;     // x1.375
  moderate: number;  // x1.55
  active: number;    // x1.725
  athlete: number;   // x1.9
}

export interface BodyProfileIndices {
  bmi: number;
  bmiCategory: BmiCategory;
  bmiCategoryLabel: string;
  healthyWeightMinKg: number;
  healthyWeightMaxKg: number;
  idealWeightKg: number;
  bmrKcal: number;
  tdee: TdeeBands;
  estimatedBodyFatPct: number;
  leanBodyMassKg: number;
  fatMassKg: number;
  bsaM2: number;
  hrMaxTanaka: number;
  hrMaxClassic: number;
  hrZones: HeartRateZone[];
  estimatedStrideMeters: number;
  dailyHydrationLiters: number;
}

export interface BodyProfileValidation {
  valid: boolean;
  errors: Partial<Record<'weightKg' | 'heightCm' | 'ageYears' | 'sex', string>>;
}

export const BODY_PROFILE_LIMITS = {
  minWeightKg: 20,
  maxWeightKg: 300,
  minHeightCm: 100,
  maxHeightCm: 250,
  minAgeYears: 10,
  maxAgeYears: 120,
} as const;

const round1 = (n: number): number => Math.round(n * 10) / 10;
const round2 = (n: number): number => Math.round(n * 100) / 100;

export function validateBodyProfile(input: Partial<LocalBodyProfileInput>): BodyProfileValidation {
  const errors: BodyProfileValidation['errors'] = {};

  if (input.sex !== 'male' && input.sex !== 'female') {
    errors.sex = 'Select Male or Female';
  }

  if (
    typeof input.weightKg !== 'number' ||
    !Number.isFinite(input.weightKg) ||
    input.weightKg < BODY_PROFILE_LIMITS.minWeightKg ||
    input.weightKg > BODY_PROFILE_LIMITS.maxWeightKg
  ) {
    errors.weightKg = `Weight must be between ${BODY_PROFILE_LIMITS.minWeightKg} and ${BODY_PROFILE_LIMITS.maxWeightKg} kg`;
  }

  if (
    typeof input.heightCm !== 'number' ||
    !Number.isFinite(input.heightCm) ||
    input.heightCm < BODY_PROFILE_LIMITS.minHeightCm ||
    input.heightCm > BODY_PROFILE_LIMITS.maxHeightCm
  ) {
    errors.heightCm = `Height must be between ${BODY_PROFILE_LIMITS.minHeightCm} and ${BODY_PROFILE_LIMITS.maxHeightCm} cm`;
  }

  if (
    typeof input.ageYears !== 'number' ||
    !Number.isFinite(input.ageYears) ||
    !Number.isInteger(input.ageYears) ||
    input.ageYears < BODY_PROFILE_LIMITS.minAgeYears ||
    input.ageYears > BODY_PROFILE_LIMITS.maxAgeYears
  ) {
    errors.ageYears = `Age must be a whole number between ${BODY_PROFILE_LIMITS.minAgeYears} and ${BODY_PROFILE_LIMITS.maxAgeYears}`;
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

export function classifyBmi(bmi: number): { category: BmiCategory; label: string } {
  if (bmi < 18.5) return { category: 'underweight', label: 'Underweight' };
  if (bmi < 25.0) return { category: 'normal', label: 'Normal Weight' };
  if (bmi < 30.0) return { category: 'overweight', label: 'Overweight' };
  if (bmi < 35.0) return { category: 'obese_1', label: 'Obesity Class I' };
  if (bmi < 40.0) return { category: 'obese_2', label: 'Obesity Class II' };
  return { category: 'obese_3', label: 'Obesity Class III' };
}

export function computeBodyProfileIndices(profile: LocalBodyProfileInput): BodyProfileIndices {
  const { weightKg, heightCm, ageYears, sex } = profile;
  const heightM = heightCm / 100;
  const heightM2 = heightM * heightM;
  const isMale = sex === 'male';

  // BMI (kg/m^2)
  const bmiRaw = weightKg / heightM2;
  const bmi = round1(bmiRaw);
  const { category: bmiCategory, label: bmiCategoryLabel } = classifyBmi(bmiRaw);

  // WHO healthy weight range (BMI 18.5 - 24.9)
  const healthyWeightMinKg = round1(18.5 * heightM2);
  const healthyWeightMaxKg = round1(24.9 * heightM2);

  // Devine Ideal Body Weight (cm -> inches above 60 in / 5 ft)
  const inchesOver5Ft = Math.max(0, heightCm / 2.54 - 60);
  const idealWeightKg = round1((isMale ? 50.0 : 45.5) + 2.3 * inchesOver5Ft);

  // Mifflin-St Jeor Basal Metabolic Rate (kcal/day)
  const bmrRaw = 10 * weightKg + 6.25 * heightCm - 5 * ageYears + (isMale ? 5 : -161);
  const bmrKcal = Math.max(500, Math.round(bmrRaw));

  // Total Daily Energy Expenditure bands
  const tdee: TdeeBands = {
    sedentary: Math.round(bmrKcal * 1.2),
    light: Math.round(bmrKcal * 1.375),
    moderate: Math.round(bmrKcal * 1.55),
    active: Math.round(bmrKcal * 1.725),
    athlete: Math.round(bmrKcal * 1.9),
  };

  // Deurenberg estimated body fat percentage
  const sexFactor = isMale ? 1 : 0;
  const bodyFatRaw = 1.2 * bmiRaw + 0.23 * ageYears - 10.8 * sexFactor - 5.4;
  const estimatedBodyFatPct = round1(Math.min(65, Math.max(3, bodyFatRaw)));

  // Boer Lean Body Mass (kg)
  const lbmRaw = isMale
    ? 0.407 * weightKg + 0.267 * heightCm - 19.2
    : 0.252 * weightKg + 0.473 * heightCm - 48.3;
  const leanBodyMassKg = round1(Math.min(weightKg, Math.max(15, lbmRaw)));
  const fatMassKg = round1(Math.max(0, weightKg - leanBodyMassKg));

  // Mosteller Body Surface Area (m^2)
  const bsaM2 = round2(Math.sqrt((heightCm * weightKg) / 3600));

  // Maximum Heart Rate (Tanaka & Classic Fox) + 5 training zones
  const hrMaxTanaka = Math.round(208 - 0.7 * ageYears);
  const hrMaxClassic = Math.max(100, 220 - ageYears);
  const hrZones: HeartRateZone[] = [
    { zone: 1, name: 'Recovery', minPct: 50, maxPct: 60, minBpm: Math.round(hrMaxTanaka * 0.5), maxBpm: Math.round(hrMaxTanaka * 0.6) },
    { zone: 2, name: 'Endurance', minPct: 60, maxPct: 70, minBpm: Math.round(hrMaxTanaka * 0.6), maxBpm: Math.round(hrMaxTanaka * 0.7) },
    { zone: 3, name: 'Tempo', minPct: 70, maxPct: 80, minBpm: Math.round(hrMaxTanaka * 0.7), maxBpm: Math.round(hrMaxTanaka * 0.8) },
    { zone: 4, name: 'Threshold', minPct: 80, maxPct: 90, minBpm: Math.round(hrMaxTanaka * 0.8), maxBpm: Math.round(hrMaxTanaka * 0.9) },
    { zone: 5, name: 'VO2 Max', minPct: 90, maxPct: 100, minBpm: Math.round(hrMaxTanaka * 0.9), maxBpm: hrMaxTanaka },
  ];

  // Sex-specific walking/running stride baseline
  const estimatedStrideMeters = round2((heightCm * (isMale ? 0.415 : 0.413)) / 100);

  // Daily baseline hydration (33 mL/kg)
  const dailyHydrationLiters = round1(weightKg * 0.033);

  return {
    bmi,
    bmiCategory,
    bmiCategoryLabel,
    healthyWeightMinKg,
    healthyWeightMaxKg,
    idealWeightKg,
    bmrKcal,
    tdee,
    estimatedBodyFatPct,
    leanBodyMassKg,
    fatMassKg,
    bsaM2,
    hrMaxTanaka,
    hrMaxClassic,
    hrZones,
    estimatedStrideMeters,
    dailyHydrationLiters,
  };
}

/**
 * Computes personalized active calories burned using individual Mifflin-St Jeor RMR
 * (corrected MET model) plus optional climbing energy for elevation gain (D+).
 *
 * Corrected MET accounts for weight, height, age, and biological sex:
 *   kcal = MET * (BMR / 24) * hours + climbingKcal
 * where climbing mechanical work (~24% efficiency) adds:
 *   (weightKg * 9.81 * elevGainM) / (4184 * 0.24) ≈ weightKg * elevGainM * 0.00977
 */
export function computePersonalizedCalories(
  met: number,
  durationSeconds: number,
  profile: LocalBodyProfileInput,
  elevationGainMeters: number = 0
): number {
  if (durationSeconds <= 0 || met <= 0) return 0;
  const hours = durationSeconds / 3600;
  const indices = computeBodyProfileIndices(profile);
  const bmrPerHour = indices.bmrKcal / 24;
  const baseKcal = met * bmrPerHour * hours;
  const climbKcal =
    elevationGainMeters > 0 ? profile.weightKg * elevationGainMeters * 0.00977 : 0;
  return Math.max(0, Math.round(baseKcal + climbKcal));
}
