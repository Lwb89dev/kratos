/**
 * LoginScreen - Kratos sovereign Nostr onboarding & authentication
 * Minimalist Spartan-Violet hero, instant local identity forge, Amber NIP-55, and nsec import.
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Dimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../styles/theme';
import { useAuth } from '../contexts/AuthContext';
import { validateNsec } from '../utils/nostr';
import { KratosBrandMark } from '../components/ui/KratosBrandMark';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');
const IS_SMALL_DEVICE = SCREEN_HEIGHT < 720;

interface LoginScreenProps {}

export const LoginScreen: React.FC<LoginScreenProps> = () => {
  const { signIn, signUp, signInWithAmber } = useAuth();
  const insets = useSafeAreaInsets();

  const [showInput, setShowInput] = useState(false);
  const [nsecInput, setNsecInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [amberStage, setAmberStage] = useState<string>('');

  const handleShowInput = () => {
    setShowInput(true);
    setError(null);
  };

  const handleNsecChange = (text: string) => {
    setNsecInput(text.trim());
    if (error) setError(null);
  };

  const handleLogin = async () => {
    if (!nsecInput) {
      setError('Please enter your nsec key');
      return;
    }

    if (!validateNsec(nsecInput)) {
      setError('That is not a valid nsec. It should start with "nsec1".');
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const result = await signIn(nsecInput);
      if (!result.success) {
        setError(result.error || 'Authentication failed. Please try again.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An unexpected error occurred');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignUp = async () => {
    setIsLoading(true);
    setError(null);

    try {
      const result = await signUp();
      if (!result.success) {
        setError(result.error || 'Failed to create identity. Please try again.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An unexpected error occurred');
    } finally {
      setIsLoading(false);
    }
  };

  const handleAmberLogin = async () => {
    setIsLoading(true);
    setError(null);
    setAmberStage('Opening Amber...');

    try {
      const result = await signInWithAmber();
      if (result.success) {
        setAmberStage('Connected! Loading profile...');
      } else {
        setAmberStage('');
        if (result.error?.includes('timeout')) {
          setError(
            'Amber request timed out.\nApprove the request in Amber and try again.'
          );
        } else if (
          result.error?.includes('not installed') ||
          result.error?.includes('not found')
        ) {
          setError(
            'Amber signer not found. Install Amber from F-Droid or GitHub.'
          );
        } else if (result.error?.includes('permission')) {
          setError(
            'Grant signing permissions in Amber so Kratos can sign your workouts.'
          );
        } else {
          setError(result.error || 'Amber authentication failed. Please try again.');
        }
      }
    } catch (err) {
      setAmberStage('');
      const msg = err instanceof Error ? err.message : 'An unexpected error occurred';
      setError(
        msg.includes('Could not open Amber')
          ? 'Could not open Amber. Ensure Amber is installed with a configured key.'
          : msg
      );
    } finally {
      setIsLoading(false);
      setTimeout(() => setAmberStage(''), 2000);
    }
  };

  const handleBack = () => {
    setShowInput(false);
    setNsecInput('');
    setError(null);
  };

  return (
    <View style={styles.container}>
      <LinearGradient
        colors={['#1E1042', '#0D0919', '#07060B', '#050408']}
        locations={[0, 0.34, 0.68, 1]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardView}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            {
              paddingTop: insets.top + (IS_SMALL_DEVICE ? 24 : 44),
              paddingBottom: Math.max(insets.bottom, 20) + 16,
            },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Hero Emblem */}
          <View style={styles.heroSection}>
            <KratosBrandMark
              size={IS_SMALL_DEVICE ? 136 : 168}
              showWordmark
              subtitle="SOVEREIGN MULTI-SPORT TRACKER"
            />

            <View style={styles.pillRow}>
              <View style={styles.featurePill}>
                <Ionicons name="shield-checkmark-outline" size={13} color={theme.colors.violetBright} />
                <Text style={styles.featurePillText}>Zero GMS</Text>
              </View>
              <View style={styles.featurePill}>
                <Ionicons name="compass-outline" size={13} color={theme.colors.violetBright} />
                <Text style={styles.featurePillText}>10 Sports</Text>
              </View>
              <View style={styles.featurePill}>
                <Ionicons name="watch-outline" size={13} color={theme.colors.violetBright} />
                <Text style={styles.featurePillText}>SpellboundOS</Text>
              </View>
            </View>
          </View>

          {/* Authentication Card */}
          <View style={styles.authCard}>
            {!showInput ? (
              <View style={styles.actionStack}>
                {/* Primary CTA — Forge instant local Nostr identity */}
                <TouchableOpacity
                  onPress={handleSignUp}
                  activeOpacity={0.85}
                  disabled={isLoading}
                  style={styles.primaryBtnWrapper}
                >
                  <LinearGradient
                    colors={['#A855F7', '#8B5CF6', '#6D28D9']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={styles.primaryBtn}
                  >
                    {isLoading && !amberStage ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <>
                        <Ionicons name="flash" size={20} color="#FFFFFF" />
                        <Text style={styles.primaryBtnText}>Start Training</Text>
                      </>
                    )}
                  </LinearGradient>
                </TouchableOpacity>
                <Text style={styles.ctaCaption}>
                  Generates a local Nostr key on-device. No account, no cloud.
                </Text>

                <View style={styles.divider}>
                  <View style={styles.dividerLine} />
                  <Text style={styles.dividerText}>EXISTING NOSTR KEY</Text>
                  <View style={styles.dividerLine} />
                </View>

                {/* Amber NIP-55 Signer */}
                <TouchableOpacity
                  style={styles.secondaryBtn}
                  onPress={handleAmberLogin}
                  disabled={isLoading}
                  activeOpacity={0.8}
                >
                  {isLoading && amberStage ? (
                    <View style={styles.inlineLoading}>
                      <ActivityIndicator size="small" color={theme.colors.violetBright} />
                      <Text style={styles.secondaryBtnText}>{amberStage}</Text>
                    </View>
                  ) : (
                    <>
                      <Ionicons name="key-outline" size={18} color={theme.colors.gold} />
                      <Text style={styles.secondaryBtnText}>Sign in with Amber (NIP-55)</Text>
                    </>
                  )}
                </TouchableOpacity>

                {/* Direct nsec sign in */}
                <TouchableOpacity
                  style={styles.ghostBtn}
                  onPress={handleShowInput}
                  disabled={isLoading}
                  activeOpacity={0.75}
                >
                  <Ionicons name="lock-closed-outline" size={16} color={theme.colors.textSecondary} />
                  <Text style={styles.ghostBtnText}>Import nsec key</Text>
                </TouchableOpacity>

                {error && (
                  <View style={styles.errorBox}>
                    <Ionicons name="alert-circle-outline" size={16} color={theme.colors.error} />
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                )}
              </View>
            ) : (
              <View style={styles.inputStack}>
                <View style={styles.inputHeader}>
                  <TouchableOpacity style={styles.backPill} onPress={handleBack}>
                    <Ionicons name="arrow-back" size={18} color={theme.colors.text} />
                    <Text style={styles.backText}>Back</Text>
                  </TouchableOpacity>
                </View>

                <Text style={styles.inputTitle}>Import Nostr Key</Text>
                <Text style={styles.inputSubtitle}>
                  Stored encrypted in Android Keystore. Never leaves your phone.
                </Text>

                <TextInput
                  style={[styles.textInput, error && styles.textInputError]}
                  value={nsecInput}
                  onChangeText={handleNsecChange}
                  placeholder="nsec1..."
                  placeholderTextColor={theme.colors.textDark}
                  secureTextEntry={true}
                  autoCapitalize="none"
                  autoCorrect={false}
                  multiline={false}
                  editable={!isLoading}
                />

                {error && (
                  <View style={styles.errorBox}>
                    <Ionicons name="alert-circle-outline" size={16} color={theme.colors.error} />
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                )}

                <TouchableOpacity
                  onPress={handleLogin}
                  disabled={!nsecInput || isLoading}
                  activeOpacity={0.85}
                  style={[
                    styles.primaryBtnWrapper,
                    (!nsecInput || isLoading) && styles.btnDisabled,
                  ]}
                >
                  <LinearGradient
                    colors={['#A855F7', '#8B5CF6', '#6D28D9']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={styles.primaryBtn}
                  >
                    {isLoading ? (
                      <View style={styles.inlineLoading}>
                        <ActivityIndicator size="small" color="#FFFFFF" />
                        <Text style={styles.primaryBtnText}>Authenticating...</Text>
                      </View>
                    ) : (
                      <Text style={styles.primaryBtnText}>Unlock Identity</Text>
                    )}
                  </LinearGradient>
                </TouchableOpacity>
              </View>
            )}
          </View>

          <Text style={styles.footerNote}>
            Pure AOSP GPS • NIP-101e Open Protocol • MIT Open Source
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 22,
    justifyContent: 'space-between',
  },
  heroSection: {
    alignItems: 'center',
    marginBottom: 24,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 18,
  },
  featurePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(139, 92, 246, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.28)',
  },
  featurePillText: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.textSecondary,
    letterSpacing: 0.4,
  },
  authCard: {
    backgroundColor: theme.colors.cardBackground,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.45,
    shadowRadius: 24,
    elevation: 8,
  },
  actionStack: {
    gap: 12,
  },
  primaryBtnWrapper: {
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#8B5CF6',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.4,
    shadowRadius: 14,
    elevation: 6,
  },
  primaryBtn: {
    height: 56,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  primaryBtnText: {
    fontSize: 17,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.5,
  },
  ctaCaption: {
    fontSize: 12,
    color: theme.colors.textMuted,
    textAlign: 'center',
    marginTop: -2,
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 6,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: theme.colors.border,
  },
  dividerText: {
    marginHorizontal: 10,
    fontSize: 10,
    fontWeight: '700',
    color: theme.colors.textMuted,
    letterSpacing: 1.4,
  },
  secondaryBtn: {
    height: 50,
    borderRadius: 14,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
  },
  secondaryBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.text,
  },
  ghostBtn: {
    height: 44,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  ghostBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: theme.colors.textSecondary,
  },
  inputStack: {
    gap: 12,
  },
  inputHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  backPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  backText: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.text,
  },
  inputTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: theme.colors.textBright,
    marginTop: 4,
  },
  inputSubtitle: {
    fontSize: 13,
    color: theme.colors.textMuted,
    lineHeight: 18,
  },
  textInput: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 15,
    color: theme.colors.text,
    marginTop: 4,
  },
  textInputError: {
    borderColor: theme.colors.error,
  },
  btnDisabled: {
    opacity: 0.45,
  },
  inlineLoading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.3)',
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    color: '#FCA5A5',
    lineHeight: 18,
  },
  footerNote: {
    marginTop: 22,
    fontSize: 11,
    fontWeight: '600',
    color: theme.colors.textDark,
    textAlign: 'center',
    letterSpacing: 0.6,
  },
});
