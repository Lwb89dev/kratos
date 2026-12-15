/**
 * LoginScreen - Hardened External-Signer-Only Nostr Onboarding
 *
 * Security model:
 * - Kratos NEVER accepts, generates, or stores an `nsec` private key.
 * - Authentication is strictly via:
 *   1. Amber (NIP-55 Android isolated signer, package-pinned)
 *   2. Remote Bunker (NIP-46 `bunker://...` over validated `wss://` relays)
 */

import React, { useEffect, useState } from 'react';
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
import { AuthService } from '../services/auth/authService';
import { validateBunkerUri } from '../utils/security';
import { KratosBrandMark } from '../components/ui/KratosBrandMark';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');
const IS_SMALL_DEVICE = SCREEN_HEIGHT < 720;

interface LoginScreenProps {}

export const LoginScreen: React.FC<LoginScreenProps> = () => {
  const { signInWithAmber, signInWithBunker } = useAuth();
  const insets = useSafeAreaInsets();

  const [showBunkerInput, setShowBunkerInput] = useState(false);
  const [bunkerInput, setBunkerInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [legacyNotice, setLegacyNotice] = useState<boolean>(false);

  useEffect(() => {
    AuthService.consumeLegacyNsecPurgedNotice()
      .then((hadLegacy) => {
        if (hadLegacy) setLegacyNotice(true);
      })
      .catch(() => {});
  }, []);

  const handleAmberLogin = async () => {
    setIsLoading(true);
    setError(null);
    setStatusMessage('Opening Amber (NIP-55)...');

    try {
      const result = await signInWithAmber();
      if (result.success) {
        setStatusMessage('Connected! Decrypting vault...');
      } else {
        setStatusMessage('');
        if (result.error?.includes('timeout')) {
          setError('Amber request timed out. Approve the request in Amber and try again.');
        } else if (
          result.error?.includes('not installed') ||
          result.error?.includes('not found')
        ) {
          setError(
            'Amber signer not found. Install Amber (com.greenart7c3.nostrsigner) from Zapstore, Obtainium, F-Droid, or GitHub.'
          );
        } else if (result.error?.includes('permission')) {
          setError('Grant signing permissions in Amber so Kratos can sign your workouts.');
        } else {
          setError(result.error || 'Amber authentication failed. Please try again.');
        }
      }
    } catch (err) {
      setStatusMessage('');
      setError(err instanceof Error ? err.message : 'Amber authentication failed.');
    } finally {
      setIsLoading(false);
      setTimeout(() => setStatusMessage(''), 2000);
    }
  };

  const handleBunkerLogin = async () => {
    const check = validateBunkerUri(bunkerInput);
    if (!check.valid) {
      setError(check.error);
      return;
    }

    setIsLoading(true);
    setError(null);
    setStatusMessage('Handshaking with NIP-46 Bunker...');

    try {
      const result = await signInWithBunker(check.data.normalizedUri);
      if (result.success) {
        // Immediately wipe bunker://...&secret= URI from React component state
        setBunkerInput('');
        setStatusMessage('Bunker paired! Decrypting vault...');
      } else {
        setStatusMessage('');
        setError(result.error || 'Could not connect to remote bunker.');
      }
    } catch (err) {
      setStatusMessage('');
      setError(err instanceof Error ? err.message : 'Bunker connection failed.');
    } finally {
      setIsLoading(false);
    }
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
              size={IS_SMALL_DEVICE ? 132 : 164}
              showWordmark
              subtitle="HARDENED AOSP MULTI-SPORT TRACKER"
            />

            <View style={styles.pillRow}>
              <View style={styles.featurePill}>
                <Ionicons name="shield-checkmark-outline" size={13} color={theme.colors.violetBright} />
                <Text style={styles.featurePillText}>Zero nsec</Text>
              </View>
              <View style={styles.featurePill}>
                <Ionicons name="lock-closed-outline" size={13} color={theme.colors.violetBright} />
                <Text style={styles.featurePillText}>AES-256-GCM</Text>
              </View>
              <View style={styles.featurePill}>
                <Ionicons name="watch-outline" size={13} color={theme.colors.violetBright} />
                <Text style={styles.featurePillText}>Zero GMS</Text>
              </View>
            </View>
          </View>

          {legacyNotice && (
            <View style={styles.noticeBox}>
              <Ionicons name="shield-outline" size={18} color={theme.colors.gold} />
              <Text style={styles.noticeText}>
                Security upgrade: local nsec storage has been permanently removed and erased.
                Reconnect your identity with Amber or a NIP-46 Bunker — your encrypted workouts are safe.
              </Text>
            </View>
          )}

          {/* Authentication Card */}
          <View style={styles.authCard}>
            {!showBunkerInput ? (
              <View style={styles.actionStack}>
                {/* Primary CTA — Amber NIP-55 Signer */}
                <TouchableOpacity
                  onPress={handleAmberLogin}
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
                    {isLoading && statusMessage ? (
                      <View style={styles.inlineLoading}>
                        <ActivityIndicator size="small" color="#FFFFFF" />
                        <Text style={styles.primaryBtnText}>{statusMessage}</Text>
                      </View>
                    ) : (
                      <>
                        <Ionicons name="key" size={20} color="#FFFFFF" />
                        <Text style={styles.primaryBtnText}>Sign in with Amber</Text>
                      </>
                    )}
                  </LinearGradient>
                </TouchableOpacity>
                <Text style={styles.ctaCaption}>
                  NIP-55 hardware-isolated signer. Your private key never touches Kratos.
                </Text>

                <View style={styles.divider}>
                  <View style={styles.dividerLine} />
                  <Text style={styles.dividerText}>OR REMOTE SIGNER</Text>
                  <View style={styles.dividerLine} />
                </View>

                {/* Secondary CTA — NIP-46 Bunker */}
                <TouchableOpacity
                  style={styles.secondaryBtn}
                  onPress={() => {
                    setShowBunkerInput(true);
                    setError(null);
                  }}
                  disabled={isLoading}
                  activeOpacity={0.8}
                >
                  <Ionicons name="server-outline" size={18} color={theme.colors.violetBright} />
                  <Text style={styles.secondaryBtnText}>Connect NIP-46 Bunker</Text>
                </TouchableOpacity>

                <View style={styles.securityFootnote}>
                  <Ionicons name="lock-closed" size={12} color={theme.colors.success} />
                  <Text style={styles.securityFootnoteText}>
                    Direct nsec paste is disabled by design to prevent key exfiltration.
                  </Text>
                </View>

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
                  <TouchableOpacity
                    style={styles.backPill}
                    onPress={() => {
                      setShowBunkerInput(false);
                      setBunkerInput('');
                      setError(null);
                    }}
                  >
                    <Ionicons name="arrow-back" size={18} color={theme.colors.text} />
                    <Text style={styles.backText}>Back</Text>
                  </TouchableOpacity>
                </View>

                <Text style={styles.inputTitle}>Connect NIP-46 Bunker</Text>
                <Text style={styles.inputSubtitle}>
                  Paste your bunker:// URI from nsecBunker, Amber remote, or Primal/Keycast. Only
                  encrypted wss:// public relays are accepted.
                </Text>

                <TextInput
                  style={[styles.textInput, error && styles.textInputError]}
                  value={bunkerInput}
                  onChangeText={(t) => {
                    setBunkerInput(t.trim());
                    if (error) setError(null);
                  }}
                  placeholder="bunker://<64-hex-pubkey>?relay=wss://...&secret=..."
                  placeholderTextColor={theme.colors.textDark}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="off"
                  importantForAutofill="no"
                  spellCheck={false}
                  textContentType="none"
                  multiline={true}
                  numberOfLines={3}
                  editable={!isLoading}
                />

                {error && (
                  <View style={styles.errorBox}>
                    <Ionicons name="alert-circle-outline" size={16} color={theme.colors.error} />
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                )}

                <TouchableOpacity
                  onPress={handleBunkerLogin}
                  disabled={!bunkerInput || isLoading}
                  activeOpacity={0.85}
                  style={[
                    styles.primaryBtnWrapper,
                    (!bunkerInput || isLoading) && styles.btnDisabled,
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
                        <Text style={styles.primaryBtnText}>
                          {statusMessage || 'Connecting...'}
                        </Text>
                      </View>
                    ) : (
                      <Text style={styles.primaryBtnText}>Pair Bunker Signer</Text>
                    )}
                  </LinearGradient>
                </TouchableOpacity>
              </View>
            )}
          </View>

          <Text style={styles.footerNote}>
            Pure AOSP GPS • External Signers Only • AES-256-GCM Encrypted Storage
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
    marginBottom: 20,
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
  noticeBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 13,
    borderRadius: 14,
    marginBottom: 14,
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.35)',
  },
  noticeText: {
    flex: 1,
    fontSize: 12,
    color: '#FDE68A',
    lineHeight: 17,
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
    paddingHorizontal: 14,
  },
  primaryBtnText: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.4,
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
    marginVertical: 4,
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
  securityFootnote: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 4,
  },
  securityFootnoteText: {
    fontSize: 11,
    color: theme.colors.textMuted,
    textAlign: 'center',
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
    fontSize: 21,
    fontWeight: '800',
    color: theme.colors.textBright,
    marginTop: 4,
  },
  inputSubtitle: {
    fontSize: 12,
    color: theme.colors.textMuted,
    lineHeight: 18,
  },
  textInput: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 13,
    color: theme.colors.text,
    minHeight: 74,
    textAlignVertical: 'top',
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
    fontSize: 12,
    color: '#FCA5A5',
    lineHeight: 17,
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
