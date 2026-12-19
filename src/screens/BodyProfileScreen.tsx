/**
 * BodyProfileScreen - Strictly On-Device Biometric Profiling Screen
 *
 * Collects Weight (kg), Height (cm), Age (years), and Biological Sex ('male' | 'female')
 * to compute BMI, BMR, TDEE, Ideal Weight & Healthy Range, Body Fat %, Lean Body Mass,
 * BSA, Max Heart Rate & 5 Training Zones, Stride Length, and personalized workout calories.
 *
 * ZERO-NOSTR GUARANTEE:
 * Stored exclusively in hardware-backed AndroidKeyStore AES-256-GCM vault.
 * Never published to Nostr relays, never included in NIP-44 backups, never sent over network.
 */

import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import Toast from 'react-native-toast-message';

import { theme } from '../styles/theme';
import { CustomAlert } from '../components/ui/CustomAlert';
import { localBodyProfileService } from '../services/profile/LocalBodyProfileService';
import {
  computeBodyProfileIndices,
  validateBodyProfile,
  type BiologicalSex,
  type BmiCategory,
} from '../utils/bodyProfileMetrics';

function bmiCategoryColor(cat: BmiCategory): string {
  switch (cat) {
    case 'underweight':
      return '#38BDF8';
    case 'normal':
      return theme.colors.success;
    case 'overweight':
      return theme.colors.warning;
    default:
      return theme.colors.error;
  }
}

export const BodyProfileScreen: React.FC = () => {
  const navigation = useNavigation<any>();

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [hasSavedProfile, setHasSavedProfile] = useState(false);

  const [sex, setSex] = useState<BiologicalSex | null>(null);
  const [weightText, setWeightText] = useState('');
  const [heightText, setHeightText] = useState('');
  const [ageText, setAgeText] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [alertConfig, setAlertConfig] = useState<{
    visible: boolean;
    title: string;
    message: string;
    buttons: any[];
  }>({ visible: false, title: '', message: '', buttons: [] });

  useFocusEffect(
    useCallback(() => {
      let mounted = true;
      setIsLoading(true);
      localBodyProfileService
        .load(true)
        .then((stored) => {
          if (!mounted) return;
          if (stored) {
            setSex(stored.sex);
            setWeightText(String(stored.weightKg));
            setHeightText(String(stored.heightCm));
            setAgeText(String(stored.ageYears));
            setHasSavedProfile(true);
          } else {
            setHasSavedProfile(false);
          }
        })
        .finally(() => {
          if (mounted) setIsLoading(false);
        });
      return () => {
        mounted = false;
      };
    }, [])
  );

  const parsedInput = useMemo(() => {
    const w = parseFloat(weightText.replace(',', '.'));
    const h = parseFloat(heightText.replace(',', '.'));
    const a = parseInt(ageText.trim(), 10);
    return {
      sex: sex ?? undefined,
      weightKg: Number.isFinite(w) ? w : undefined,
      heightCm: Number.isFinite(h) ? h : undefined,
      ageYears: Number.isFinite(a) && /^\d+$/.test(ageText.trim()) ? a : undefined,
    };
  }, [sex, weightText, heightText, ageText]);

  const liveIndices = useMemo(() => {
    const check = validateBodyProfile(parsedInput);
    if (!check.valid || !parsedInput.sex) return null;
    return computeBodyProfileIndices({
      sex: parsedInput.sex,
      weightKg: parsedInput.weightKg!,
      heightCm: parsedInput.heightCm!,
      ageYears: parsedInput.ageYears!,
    });
  }, [parsedInput]);

  const handleSave = async () => {
    const check = validateBodyProfile(parsedInput);
    if (!check.valid || !parsedInput.sex) {
      setErrors(check.errors as Record<string, string>);
      return;
    }
    setErrors({});
    setIsSaving(true);
    try {
      await localBodyProfileService.save({
        sex: parsedInput.sex,
        weightKg: parsedInput.weightKg!,
        heightCm: parsedInput.heightCm!,
        ageYears: parsedInput.ageYears!,
      });
      setHasSavedProfile(true);
      Toast.show({
        type: 'success',
        text1: 'Private Body Profile Saved',
        text2: 'Encrypted locally on this device only — never sent to Nostr.',
        position: 'top',
        visibilityTime: 2600,
      });
    } catch (error: any) {
      setAlertConfig({
        visible: true,
        title: 'Save Failed',
        message: error?.message || 'Could not write to local encrypted vault.',
        buttons: [
          {
            text: 'OK',
            onPress: () => setAlertConfig((p) => ({ ...p, visible: false })),
          },
        ],
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleErase = () => {
    setAlertConfig({
      visible: true,
      title: 'Erase Local Body Profile?',
      message:
        'Your weight, height, age, and sex will be permanently deleted from this device. Workout calorie estimates will fall back to default 70 kg.',
      buttons: [
        {
          text: 'Cancel',
          style: 'cancel',
          onPress: () => setAlertConfig((p) => ({ ...p, visible: false })),
        },
        {
          text: 'Erase',
          style: 'destructive',
          onPress: async () => {
            setAlertConfig((p) => ({ ...p, visible: false }));
            await localBodyProfileService.clear();
            setSex(null);
            setWeightText('');
            setHeightText('');
            setAgeText('');
            setErrors({});
            setHasSavedProfile(false);
            Toast.show({
              type: 'info',
              text1: 'Local Body Profile Erased',
              position: 'bottom',
              visibilityTime: 2200,
            });
          },
        },
      ],
    });
  };

  const bmiMarkerPct = useMemo(() => {
    if (!liveIndices) return 0;
    const clamped = Math.min(40, Math.max(15, liveIndices.bmi));
    return ((clamped - 15) / 25) * 100;
  }, [liveIndices]);

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => navigation.goBack()}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons name="arrow-back" size={22} color={theme.colors.text} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Private Body Profile</Text>
          <View style={styles.lockPill}>
            <Ionicons name="shield-checkmark" size={13} color={theme.colors.success} />
            <Text style={styles.lockPillText}>LOCAL</Text>
          </View>
        </View>

        {isLoading ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="large" color={theme.colors.accent} />
          </View>
        ) : (
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* Strict Privacy Banner */}
            <View style={styles.privacyBanner}>
              <Ionicons name="lock-closed" size={18} color={theme.colors.success} />
              <View style={{ flex: 1 }}>
                <Text style={styles.privacyTitle}>On-Device Only — Zero Nostr Exposure</Text>
                <Text style={styles.privacyBody}>
                  Encrypted locally with AndroidKeyStore AES-256-GCM. Weight, height, age, sex, and
                  BMI never leave this device and are excluded from Nostr profiles, workout notes,
                  and relay backups.
                </Text>
              </View>
            </View>

            {/* Input Form Card */}
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Your Measurements</Text>

              {/* Sex Selector (Strictly Male / Female) */}
              <Text style={styles.label}>Biological Sex</Text>
              <View style={styles.sexRow}>
                <TouchableOpacity
                  style={[styles.sexBtn, sex === 'male' && styles.sexBtnActive]}
                  onPress={() => {
                    setSex('male');
                    setErrors((e) => ({ ...e, sex: '' }));
                  }}
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name="male"
                    size={18}
                    color={sex === 'male' ? '#FFFFFF' : theme.colors.textSecondary}
                  />
                  <Text style={[styles.sexText, sex === 'male' && styles.sexTextActive]}>
                    Male
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.sexBtn, sex === 'female' && styles.sexBtnActive]}
                  onPress={() => {
                    setSex('female');
                    setErrors((e) => ({ ...e, sex: '' }));
                  }}
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name="female"
                    size={18}
                    color={sex === 'female' ? '#FFFFFF' : theme.colors.textSecondary}
                  />
                  <Text style={[styles.sexText, sex === 'female' && styles.sexTextActive]}>
                    Female
                  </Text>
                </TouchableOpacity>
              </View>
              {!!errors.sex && <Text style={styles.errorText}>{errors.sex}</Text>}

              <View style={styles.inputRow}>
                <View style={styles.inputCol}>
                  <Text style={styles.label}>Weight (kg)</Text>
                  <TextInput
                    style={styles.input}
                    value={weightText}
                    onChangeText={(t) => {
                      setWeightText(t);
                      setErrors((e) => ({ ...e, weightKg: '' }));
                    }}
                    placeholder="72.5"
                    placeholderTextColor={theme.colors.textMuted}
                    keyboardType="decimal-pad"
                    maxLength={6}
                  />
                  {!!errors.weightKg && <Text style={styles.errorText}>{errors.weightKg}</Text>}
                </View>

                <View style={styles.inputCol}>
                  <Text style={styles.label}>Height (cm)</Text>
                  <TextInput
                    style={styles.input}
                    value={heightText}
                    onChangeText={(t) => {
                      setHeightText(t);
                      setErrors((e) => ({ ...e, heightCm: '' }));
                    }}
                    placeholder="178"
                    placeholderTextColor={theme.colors.textMuted}
                    keyboardType="decimal-pad"
                    maxLength={6}
                  />
                  {!!errors.heightCm && <Text style={styles.errorText}>{errors.heightCm}</Text>}
                </View>

                <View style={styles.inputCol}>
                  <Text style={styles.label}>Age (yrs)</Text>
                  <TextInput
                    style={styles.input}
                    value={ageText}
                    onChangeText={(t) => {
                      setAgeText(t);
                      setErrors((e) => ({ ...e, ageYears: '' }));
                    }}
                    placeholder="34"
                    placeholderTextColor={theme.colors.textMuted}
                    keyboardType="number-pad"
                    maxLength={3}
                  />
                  {!!errors.ageYears && <Text style={styles.errorText}>{errors.ageYears}</Text>}
                </View>
              </View>

              <View style={styles.actionRow}>
                <TouchableOpacity
                  style={[styles.saveBtn, isSaving && { opacity: 0.6 }]}
                  onPress={handleSave}
                  disabled={isSaving}
                  activeOpacity={0.85}
                >
                  {isSaving ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <Ionicons name="shield-checkmark-outline" size={17} color="#FFFFFF" />
                      <Text style={styles.saveBtnText}>Save Locally</Text>
                    </>
                  )}
                </TouchableOpacity>

                {hasSavedProfile && (
                  <TouchableOpacity style={styles.eraseBtn} onPress={handleErase} activeOpacity={0.8}>
                    <Ionicons name="trash-outline" size={16} color={theme.colors.error} />
                    <Text style={styles.eraseBtnText}>Erase</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>

            {/* Computed Biometric Indices Dashboard */}
            {liveIndices && (
              <>
                {/* BMI & Weight Targets */}
                <View style={styles.card}>
                  <View style={styles.cardHeaderRow}>
                    <Text style={styles.sectionTitle}>BMI & Weight Profile</Text>
                    <View
                      style={[
                        styles.catBadge,
                        { borderColor: bmiCategoryColor(liveIndices.bmiCategory) },
                      ]}
                    >
                      <Text
                        style={[
                          styles.catBadgeText,
                          { color: bmiCategoryColor(liveIndices.bmiCategory) },
                        ]}
                      >
                        {liveIndices.bmiCategoryLabel}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.bmiHeroRow}>
                    <Text style={styles.bmiBigValue}>{liveIndices.bmi.toFixed(1)}</Text>
                    <Text style={styles.bmiUnit}>kg/m²</Text>
                  </View>

                  {/* Visual BMI Scale Bar (15 - 40) */}
                  <View style={styles.bmiBarWrap}>
                    <View style={styles.bmiBarTrack}>
                      <View style={[styles.bmiSeg, { flex: 3.5, backgroundColor: '#38BDF8' }]} />
                      <View style={[styles.bmiSeg, { flex: 6.5, backgroundColor: theme.colors.success }]} />
                      <View style={[styles.bmiSeg, { flex: 5.0, backgroundColor: theme.colors.warning }]} />
                      <View style={[styles.bmiSeg, { flex: 10.0, backgroundColor: theme.colors.error }]} />
                    </View>
                    <View style={[styles.bmiMarker, { left: `${bmiMarkerPct}%` }]} />
                  </View>
                  <View style={styles.bmiScaleLabels}>
                    <Text style={styles.scaleLbl}>15</Text>
                    <Text style={styles.scaleLbl}>18.5</Text>
                    <Text style={styles.scaleLbl}>25</Text>
                    <Text style={styles.scaleLbl}>30</Text>
                    <Text style={styles.scaleLbl}>40</Text>
                  </View>

                  <View style={styles.kvGrid}>
                    <View style={styles.kvBox}>
                      <Text style={styles.kvLabel}>Healthy Range</Text>
                      <Text style={styles.kvVal}>
                        {liveIndices.healthyWeightMinKg}–{liveIndices.healthyWeightMaxKg} kg
                      </Text>
                    </View>
                    <View style={styles.kvBox}>
                      <Text style={styles.kvLabel}>Ideal Weight (Devine)</Text>
                      <Text style={styles.kvVal}>{liveIndices.idealWeightKg} kg</Text>
                    </View>
                  </View>
                </View>

                {/* Metabolism: BMR & TDEE */}
                <View style={styles.card}>
                  <Text style={styles.sectionTitle}>Metabolism (Mifflin-St Jeor)</Text>
                  <View style={styles.kvGrid}>
                    <View style={styles.kvBox}>
                      <Text style={styles.kvLabel}>BMR (Resting)</Text>
                      <Text style={[styles.kvVal, { color: theme.colors.violetBright }]}>
                        {liveIndices.bmrKcal} kcal/day
                      </Text>
                    </View>
                    <View style={styles.kvBox}>
                      <Text style={styles.kvLabel}>Hydration Baseline</Text>
                      <Text style={styles.kvVal}>{liveIndices.dailyHydrationLiters} L/day</Text>
                    </View>
                  </View>

                  <Text style={styles.subHeader}>Daily Energy Expenditure (TDEE)</Text>
                  {[
                    ['Sedentary (desk)', liveIndices.tdee.sedentary],
                    ['Light (1–3 d/wk)', liveIndices.tdee.light],
                    ['Moderate (3–5 d/wk)', liveIndices.tdee.moderate],
                    ['Active (6–7 d/wk)', liveIndices.tdee.active],
                    ['Athlete (2x/day)', liveIndices.tdee.athlete],
                  ].map(([label, kcal]) => (
                    <View key={String(label)} style={styles.tdeeRow}>
                      <Text style={styles.tdeeLabel}>{label}</Text>
                      <Text style={styles.tdeeVal}>{kcal} kcal</Text>
                    </View>
                  ))}
                </View>

                {/* Body Composition & Biomechanics */}
                <View style={styles.card}>
                  <Text style={styles.sectionTitle}>Estimated Body Composition</Text>
                  <View style={styles.kvGrid}>
                    <View style={styles.kvBox}>
                      <Text style={styles.kvLabel}>Body Fat (Deurenberg)</Text>
                      <Text style={styles.kvVal}>{liveIndices.estimatedBodyFatPct}%</Text>
                    </View>
                    <View style={styles.kvBox}>
                      <Text style={styles.kvLabel}>Lean Mass (Boer)</Text>
                      <Text style={styles.kvVal}>{liveIndices.leanBodyMassKg} kg</Text>
                    </View>
                    <View style={styles.kvBox}>
                      <Text style={styles.kvLabel}>Est. Fat Mass</Text>
                      <Text style={styles.kvVal}>{liveIndices.fatMassKg} kg</Text>
                    </View>
                    <View style={styles.kvBox}>
                      <Text style={styles.kvLabel}>BSA (Mosteller)</Text>
                      <Text style={styles.kvVal}>{liveIndices.bsaM2} m²</Text>
                    </View>
                    <View style={styles.kvBox}>
                      <Text style={styles.kvLabel}>Est. Stride Length</Text>
                      <Text style={styles.kvVal}>{liveIndices.estimatedStrideMeters} m</Text>
                    </View>
                    <View style={styles.kvBox}>
                      <Text style={styles.kvLabel}>HRmax (Tanaka / 220)</Text>
                      <Text style={styles.kvVal}>
                        {liveIndices.hrMaxTanaka} / {liveIndices.hrMaxClassic} bpm
                      </Text>
                    </View>
                  </View>
                </View>

                {/* Heart Rate Training Zones */}
                <View style={styles.card}>
                  <Text style={styles.sectionTitle}>Heart Rate Training Zones</Text>
                  {liveIndices.hrZones.map((z) => (
                    <View key={z.zone} style={styles.zoneRow}>
                      <View style={styles.zoneLeft}>
                        <Text style={styles.zoneTag}>Z{z.zone}</Text>
                        <Text style={styles.zoneName}>{z.name}</Text>
                        <Text style={styles.zonePct}>
                          {z.minPct}–{z.maxPct}%
                        </Text>
                      </View>
                      <Text style={styles.zoneBpm}>
                        {z.minBpm}–{z.maxBpm} bpm
                      </Text>
                    </View>
                  ))}
                </View>
              </>
            )}
          </ScrollView>
        )}
      </KeyboardAvoidingView>

      <CustomAlert
        visible={alertConfig.visible}
        title={alertConfig.title}
        message={alertConfig.message}
        buttons={alertConfig.buttons}
        onClose={() => setAlertConfig((p) => ({ ...p, visible: false }))}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  backBtn: { padding: 6, marginRight: 8 },
  headerTitle: {
    flex: 1,
    fontSize: 18,
    fontWeight: '700',
    color: theme.colors.text,
  },
  lockPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(34, 197, 94, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(34, 197, 94, 0.4)',
  },
  lockPillText: {
    color: theme.colors.success,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  loadingWrap: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scroll: { flex: 1 },
  scrollContent: { padding: 16, paddingBottom: 36, gap: 14 },
  privacyBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(34, 197, 94, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(34, 197, 94, 0.32)',
  },
  privacyTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.success,
    marginBottom: 3,
  },
  privacyBody: {
    fontSize: 12,
    lineHeight: 17,
    color: theme.colors.textSecondary,
  },
  card: {
    backgroundColor: theme.colors.cardBackground,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 16,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.textBright,
    marginBottom: 12,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.textSecondary,
    marginBottom: 6,
  },
  sexRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 14,
  },
  sexBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
  },
  sexBtnActive: {
    backgroundColor: theme.colors.violetCore,
    borderColor: theme.colors.violetBright,
  },
  sexText: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.textSecondary,
  },
  sexTextActive: {
    color: '#FFFFFF',
  },
  inputRow: {
    flexDirection: 'row',
    gap: 10,
  },
  inputCol: { flex: 1 },
  input: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 10,
    fontSize: 16,
    fontWeight: '700',
    color: theme.colors.textBright,
    textAlign: 'center',
  },
  errorText: {
    fontSize: 11,
    color: theme.colors.error,
    marginTop: 4,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
  },
  saveBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: theme.colors.violetCore,
  },
  saveBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  eraseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: 'rgba(239, 68, 68, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.35)',
  },
  eraseBtnText: {
    color: theme.colors.error,
    fontSize: 13,
    fontWeight: '700',
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  catBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
    backgroundColor: theme.colors.surface,
  },
  catBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  bmiHeroRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    marginBottom: 10,
  },
  bmiBigValue: {
    fontSize: 38,
    fontWeight: '800',
    color: theme.colors.textBright,
  },
  bmiUnit: {
    fontSize: 14,
    color: theme.colors.textMuted,
    fontWeight: '600',
  },
  bmiBarWrap: {
    position: 'relative',
    height: 16,
    justifyContent: 'center',
    marginBottom: 4,
  },
  bmiBarTrack: {
    flexDirection: 'row',
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
  },
  bmiSeg: { height: 8 },
  bmiMarker: {
    position: 'absolute',
    width: 4,
    height: 16,
    borderRadius: 2,
    backgroundColor: '#FFFFFF',
    marginLeft: -2,
  },
  bmiScaleLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  scaleLbl: { fontSize: 10, color: theme.colors.textMuted },
  kvGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  kvBox: {
    width: '48.5%',
    backgroundColor: theme.colors.surface,
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  kvLabel: {
    fontSize: 11,
    color: theme.colors.textMuted,
    marginBottom: 3,
  },
  kvVal: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.textBright,
  },
  subHeader: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.textSecondary,
    marginTop: 14,
    marginBottom: 6,
  },
  tdeeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  tdeeLabel: { fontSize: 13, color: theme.colors.textSecondary },
  tdeeVal: { fontSize: 13, fontWeight: '700', color: theme.colors.textBright },
  zoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  zoneLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  zoneTag: {
    fontSize: 11,
    fontWeight: '800',
    color: theme.colors.violetBright,
    backgroundColor: theme.colors.violetMuted,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  zoneName: { fontSize: 13, fontWeight: '600', color: theme.colors.text },
  zonePct: { fontSize: 11, color: theme.colors.textMuted },
  zoneBpm: { fontSize: 13, fontWeight: '700', color: theme.colors.textBright },
});

export default BodyProfileScreen;
