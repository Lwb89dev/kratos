import {
  classifyBmi,
  computeBodyProfileIndices,
  computePersonalizedCalories,
  validateBodyProfile,
  type LocalBodyProfileInput,
} from '../bodyProfileMetrics';

describe('bodyProfileMetrics', () => {
  const maleProfile: LocalBodyProfileInput = {
    sex: 'male',
    weightKg: 75,
    heightCm: 180,
    ageYears: 35,
  };

  const femaleProfile: LocalBodyProfileInput = {
    sex: 'female',
    weightKg: 60,
    heightCm: 165,
    ageYears: 30,
  };

  it('validates strictly male/female biological sex and numeric bounds', () => {
    expect(validateBodyProfile(maleProfile).valid).toBe(true);
    expect(validateBodyProfile(femaleProfile).valid).toBe(true);

    expect(validateBodyProfile({ ...maleProfile, sex: 'other' as any }).valid).toBe(false);
    expect(validateBodyProfile({ ...maleProfile, sex: '' as any }).valid).toBe(false);
    expect(validateBodyProfile({ ...maleProfile, weightKg: 10 }).valid).toBe(false);
    expect(validateBodyProfile({ ...maleProfile, heightCm: 90 }).valid).toBe(false);
    expect(validateBodyProfile({ ...maleProfile, ageYears: 35.5 }).valid).toBe(false);
  });

  it('computes accurate BMI, BMR, TDEE, IBW, Body Fat, LBM, BSA, HR zones and stride for male', () => {
    const idx = computeBodyProfileIndices(maleProfile);
    expect(idx.bmi).toBeCloseTo(23.1, 1);
    expect(idx.bmiCategory).toBe('normal');
    // Mifflin-St Jeor male: 10*75 + 6.25*180 - 5*35 + 5 = 750 + 1125 - 175 + 5 = 1705
    expect(idx.bmrKcal).toBe(1705);
    expect(idx.tdee.sedentary).toBe(Math.round(1705 * 1.2));
    expect(idx.tdee.athlete).toBe(Math.round(1705 * 1.9));
    // Tanaka HRmax: round(208 - 0.7 * 35) = 184
    expect(idx.hrMaxTanaka).toBe(184);
    expect(idx.hrMaxClassic).toBe(185);
    expect(idx.hrZones).toHaveLength(5);
    expect(idx.hrZones[0].minBpm).toBe(Math.round(184 * 0.5));
    expect(idx.hrZones[4].maxBpm).toBe(184);
    expect(idx.healthyWeightMinKg).toBeCloseTo(59.9, 1);
    expect(idx.healthyWeightMaxKg).toBeCloseTo(80.7, 1);
    expect(idx.idealWeightKg).toBeGreaterThan(70);
    expect(idx.leanBodyMassKg).toBeGreaterThan(50);
    expect(idx.leanBodyMassKg + idx.fatMassKg).toBeCloseTo(75, 1);
    expect(idx.bsaM2).toBeCloseTo(1.94, 2);
    expect(idx.estimatedStrideMeters).toBeCloseTo(0.75, 2);
    expect(idx.dailyHydrationLiters).toBeCloseTo(2.5, 1);
  });

  it('computes sex-differentiated BMR, IBW, Body Fat, LBM and stride for female', () => {
    const idx = computeBodyProfileIndices(femaleProfile);
    // Mifflin-St Jeor female: 10*60 + 6.25*165 - 5*30 - 161 = 600 + 1031.25 - 150 - 161 = 1320.25 -> 1320
    expect(idx.bmrKcal).toBe(1320);
    expect(idx.bmi).toBeCloseTo(22.0, 1);
    expect(idx.bmiCategory).toBe('normal');
    expect(idx.hrMaxTanaka).toBe(187);
    expect(idx.estimatedStrideMeters).toBeCloseTo(0.68, 2);
  });

  it('classifies all WHO BMI categories', () => {
    expect(classifyBmi(17.2).category).toBe('underweight');
    expect(classifyBmi(22.0).category).toBe('normal');
    expect(classifyBmi(27.5).category).toBe('overweight');
    expect(classifyBmi(32.1).category).toBe('obese_1');
    expect(classifyBmi(36.8).category).toBe('obese_2');
    expect(classifyBmi(42.0).category).toBe('obese_3');
  });

  it('calculates personalized calories reflecting body profile and elevation gain', () => {
    const flatMale = computePersonalizedCalories(10, 3600, maleProfile, 0);
    const flatFemale = computePersonalizedCalories(10, 3600, femaleProfile, 0);
    const hillyMale = computePersonalizedCalories(10, 3600, maleProfile, 500);

    expect(flatMale).toBeGreaterThan(flatFemale);
    expect(hillyMale).toBeGreaterThan(flatMale);
    expect(computePersonalizedCalories(10, 0, maleProfile, 0)).toBe(0);
  });
});
