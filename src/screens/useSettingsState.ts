/**
 * useSettingsState - Custom hook encapsulating all SettingsScreen state and handlers
 */

import { useState, useEffect } from 'react';
import { Platform } from 'react-native';
import {
  TTSPreferencesService,
  type TTSSettings,
} from '../services/activity/TTSPreferencesService';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useNavigation } from '@react-navigation/native';
import * as SecureStore from 'expo-secure-store';
import * as Clipboard from 'expo-clipboard';
import RNRestart from 'react-native-restart';
import { encryptedVaultService } from '../services/native/EncryptedVaultService';
import LocalWorkoutStorageService, {
  ENCRYPTED_WORKOUTS_VAULT_KEY,
} from '../services/fitness/LocalWorkoutStorageService';
import { AuthService } from '../services/auth/authService';
import Toast from 'react-native-toast-message';
import { useUnitPreference } from '../hooks/useUnitPreference';
import { AutoBackupService } from '../services/backup/AutoBackupService';
import { BackupService } from '../services/backup/BackupService';
import { SecureNsecStorage } from '../services/auth/SecureNsecStorage';
import { UnifiedSigningService, type AuthMethod } from '../services/auth/UnifiedSigningService';
import { BunkerAuthProvider } from '../services/auth/providers/bunkerAuthProvider';
import { spellboundNotificationService } from '../services/native/SpellboundNotificationService';
import {
  spellboundWatchLinkService,
  type CompanionWatchStatus,
} from '../services/native/SpellboundWatchLinkService';
import {
  LOCAL_BODY_PROFILE_VAULT_KEY,
  localBodyProfileService,
} from '../services/profile/LocalBodyProfileService';
import { spellboundImportService } from '../services/fitness/SpellboundImportService';
import { aospLocationService } from '../services/native/AospLocationService';

export interface AlertState {
  visible: boolean;
  title: string;
  message: string;
  buttons: Array<{
    text: string;
    onPress?: () => void;
    style?: 'default' | 'cancel' | 'destructive';
  }>;
}

export function useSettingsState(onSignOut?: () => void | Promise<void>) {
  const navigation = useNavigation<any>();
  const { isMetric, setUnitSystem } = useUnitPreference();
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [signerType, setSignerType] = useState<AuthMethod>(null);
  const [userNpub, setUserNpub] = useState<string | null>(null);
  const [ttsSettings, setTtsSettings] = useState<TTSSettings>({
    enabled: true,
    speechRate: 1.0,
    announceOnSummary: true,
    includeSplits: false,
    announceLiveSplits: false,
  });
  const [showExportModal, setShowExportModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [autoBackupEnabled, setAutoBackupEnabled] = useState(true);
  const [lastBackupTime, setLastBackupTime] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [spellboundFitInstalled, setSpellboundFitInstalled] = useState(false);
  const [spellboundWatchAlertsEnabled, setSpellboundWatchAlertsEnabled] = useState(true);
  const [spellboundWatchStreamEnabled, setSpellboundWatchStreamEnabled] = useState(true);
  const [watchLinkStatus, setWatchLinkStatus] = useState<CompanionWatchStatus>({
    installed: false,
    bridgeAvailable: false,
    paired: false,
    connected: false,
    state: 'not_installed',
    protocolVersion: 0,
    watchBattery: -1,
    watchHeartRate: -1,
    watchAppActive: false,
  });
  const [spellboundImportedCount, setSpellboundImportedCount] = useState(0);

  const [alert, setAlert] = useState<AlertState>({
    visible: false,
    title: '',
    message: '',
    buttons: [],
  });

  const showAlert = (title: string, message: string, buttons: AlertState['buttons']) => {
    setAlert({ visible: true, title, message, buttons });
  };

  const hideAlert = () => {
    setAlert(prev => ({ ...prev, visible: false }));
  };

  useEffect(() => {
    loadSettings();
    const unsub = spellboundNotificationService.subscribeWatchActions((ev) => {
      if (ev.action === 'test_ack') {
        Toast.show({
          type: 'success',
          text1: 'SpellboundOS Confirmed!',
          text2: 'Two-way watch action loop is live.',
          position: 'top',
          visibilityTime: 3000,
        });
      } else if (ev.action === 'test_reply') {
        Toast.show({
          type: 'success',
          text1: 'Reply from SpellboundOS',
          text2: ev.replyText || 'Quick reply received',
          position: 'top',
          visibilityTime: 3200,
        });
      }
    });
    return unsub;
  }, []);

  const loadSettings = async () => {
    try {
      const ttsPrefs = await TTSPreferencesService.getTTSSettings();
      setTtsSettings(ttsPrefs);

      const npub = await AsyncStorage.getItem('@runstr:npub');
      const authMethod = await UnifiedSigningService.getInstance().getAuthMethod();

      setSignerType(authMethod);
      setUserNpub(npub);

      const autoBackup = await AutoBackupService.getInstance().isAutoBackupEnabled();
      setAutoBackupEnabled(autoBackup);
      const backupTime = await BackupService.getInstance().getLastBackupTime();
      setLastBackupTime(backupTime);

      const [sbInstalled, sbAlerts, sbStream, sbWatchStatus, sbCount] = await Promise.all([
        spellboundNotificationService.isSpellboundFitInstalled(),
        spellboundNotificationService.isWatchAlertsEnabled(),
        spellboundWatchLinkService.isWatchStreamEnabled(),
        spellboundWatchLinkService.getStatus(),
        spellboundImportService.getImportedCount(),
      ]);
      setSpellboundFitInstalled(sbInstalled || sbWatchStatus.installed);
      setSpellboundWatchAlertsEnabled(sbAlerts);
      setSpellboundWatchStreamEnabled(sbStream);
      setWatchLinkStatus(sbWatchStatus);
      setSpellboundImportedCount(sbCount);
    } catch (error) {
      console.error('Error loading settings:', error);
    }
  };

  const handleTTSSettingChange = async <K extends keyof TTSSettings>(key: K, value: TTSSettings[K]) => {
    try {
      setTtsSettings((prev) => ({ ...prev, [key]: value }));
      const updatedSettings = await TTSPreferencesService.updateTTSSetting(key, value);
      setTtsSettings(updatedSettings);
    } catch (error) {
      console.error(`Error updating TTS setting ${key}:`, error);
      const currentSettings = await TTSPreferencesService.getTTSSettings();
      setTtsSettings(currentSettings);
    }
  };

  const handleAutoBackupToggle = async (enabled: boolean) => {
    try {
      await AutoBackupService.getInstance().setAutoBackupEnabled(enabled);
      setAutoBackupEnabled(enabled);
      Toast.show({ type: 'success', text1: enabled ? 'Auto-Backup On' : 'Auto-Backup Off', position: 'bottom', visibilityTime: 2000 });
    } catch (error) {
      console.error('Error saving auto-backup setting:', error);
      const current = await AutoBackupService.getInstance().isAutoBackupEnabled();
      setAutoBackupEnabled(current);
    }
  };

  const handleSpellboundWatchAlertsToggle = async (enabled: boolean) => {
    try {
      if (enabled) {
        const perm = await spellboundNotificationService.requestNotificationPermission();
        if (perm !== 'granted') {
          showAlert(
            'Notification Permission Needed',
            'Enable Android notifications for Kratos so SpellboundFit can mirror split and workout alerts to SpellboundOS.',
            [{ text: 'OK' }]
          );
          return;
        }
      }
      await spellboundNotificationService.setWatchAlertsEnabled(enabled);
      setSpellboundWatchAlertsEnabled(enabled);
      Toast.show({
        type: 'success',
        text1: enabled ? 'SpellboundOS Alerts On' : 'SpellboundOS Alerts Off',
        position: 'bottom',
        visibilityTime: 2000,
      });
    } catch (error) {
      console.error('[Settings] SpellboundOS watch alerts toggle error:', error);
    }
  };

  const handleSpellboundWatchStreamToggle = async (enabled: boolean) => {
    try {
      await spellboundWatchLinkService.setWatchStreamEnabled(enabled);
      setSpellboundWatchStreamEnabled(enabled);
      Toast.show({
        type: 'success',
        text1: enabled ? 'Live Watch Telemetry On' : 'Live Watch Telemetry Off',
        position: 'bottom',
        visibilityTime: 2000,
      });
    } catch (error) {
      console.error('[Settings] Watch telemetry stream toggle error:', error);
    }
  };

  const handleConnectSpellboundWatch = async () => {
    try {
      const status = await spellboundWatchLinkService.connectWatch();
      setWatchLinkStatus(status);
      setSpellboundFitInstalled(status.installed);
      if (!status.installed) {
        showAlert(
          'SpellboundFit Companion Not Found',
          'Install and pair your watch in SpellboundFit (dev.spellboundfit) first, then return here to connect.',
          [{ text: 'OK' }]
        );
        return;
      }
      if (!status.paired) {
        showAlert(
          'Watch Not Paired Yet',
          'Open SpellboundFit Companion to pair your SpellboundOS watch over encrypted BLE, then tap Connect again.',
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Open SpellboundFit',
              onPress: () => {
                hideAlert();
                spellboundWatchLinkService.openCompanionApp();
              },
            },
          ]
        );
        return;
      }
      Toast.show({
        type: status.connected ? 'success' : 'info',
        text1: status.connected ? 'SpellboundOS Watch Connected' : 'Connecting via SpellboundFit…',
        text2: status.connected
          ? `Encrypted BLE v${status.protocolVersion || 2}${status.watchBattery >= 0 ? ` • Battery ${status.watchBattery}%` : ''}`
          : 'SpellboundFit Companion is reconnecting to your watch.',
        position: 'top',
        visibilityTime: 2800,
      });
    } catch (error) {
      console.error('[Settings] Watch connect error:', error);
    }
  };

  const handleOpenSpellboundCompanion = async () => {
    const opened = await spellboundWatchLinkService.openCompanionApp();
    if (!opened) {
      showAlert(
        'SpellboundFit Companion Not Installed',
        'Install the SpellboundFit Companion app (dev.spellboundfit) to pair and manage your SpellboundOS watch.',
        [{ text: 'OK' }]
      );
    }
  };

  const handleRefreshWatchLinkStatus = async () => {
    const status = await spellboundWatchLinkService.getStatus();
    setWatchLinkStatus(status);
    setSpellboundFitInstalled(status.installed);
  };

  const handleOpenBodyProfile = () => {
    const parent = navigation.getParent();
    (parent || navigation).navigate('BodyProfile' as any);
  };

  const handlePingSpellboundWatch = async () => {
    try {
      const perm = await spellboundNotificationService.requestNotificationPermission();
      if (perm !== 'granted') {
        showAlert(
          'Notification Permission Needed',
          'Grant Android notification permission so SpellboundFit can forward the test ping to SpellboundOS.',
          [{ text: 'OK' }]
        );
        return;
      }
      const ok = await spellboundNotificationService.sendWatchTestPing();
      Toast.show({
        type: ok ? 'success' : 'error',
        text1: ok ? 'Ping Sent to SpellboundOS' : 'Could not send watch ping',
        text2: ok ? 'Tap Confirm or Reply on your watch to test two-way sync.' : undefined,
        position: 'top',
        visibilityTime: 3000,
      });
    } catch (error) {
      console.error('[Settings] Watch ping error:', error);
    }
  };

  const handleImportSpellboundFromClipboard = async () => {
    try {
      const text = await Clipboard.getStringAsync();
      if (!text || !text.trim()) {
        showAlert(
          'Clipboard Empty',
          'Copy a SpellboundOS workout JSON bundle (spellbound.runstr.workout.v1) or local kind 1301 draft from SpellboundFit, then tap Import.',
          [{ text: 'OK' }]
        );
        return;
      }

      const outcome = await spellboundImportService.importJsonPayload(text.trim());
      if (outcome.status === 'IMPORTED_LOCAL') {
        const count = await spellboundImportService.getImportedCount();
        setSpellboundImportedCount(count);
        Toast.show({
          type: 'success',
          text1: 'SpellboundOS Workout Imported',
          text2: 'Saved locally — publish to Nostr from History whenever ready.',
          position: 'top',
          visibilityTime: 3000,
        });
      } else if (outcome.status === 'DUPLICATE_UUID_SKIPPED') {
        Toast.show({
          type: 'info',
          text1: 'Already Imported',
          text2: 'This SpellboundOS workout UUID is already in your local history.',
          position: 'top',
          visibilityTime: 2500,
        });
      } else {
        showAlert('Invalid SpellboundOS Payload', outcome.reason, [{ text: 'OK' }]);
      }
    } catch (error) {
      console.error('[Settings] SpellboundOS import error:', error);
      showAlert('Import Failed', 'Could not read or save the workout payload.', [{ text: 'OK' }]);
    }
  };

  const handleBack = () => {
    if (navigation.canGoBack()) {
      navigation.goBack();
    }
  };

  const handleSignOut = async () => {
    showAlert('Sign Out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: async () => {
          hideAlert();
          if (onSignOut) {
            await onSignOut();
            return;
          }
          await AuthService.signOut();
          await SecureStore.deleteItemAsync('user_nsec_secure');
          await SecureStore.deleteItemAsync('nwc_string');
          await AsyncStorage.multiRemove([
            '@runstr:user_nsec', '@runstr:npub', '@runstr:hex_pubkey',
            '@runstr:auth_method', '@runstr:amber_pubkey',
          ]);
          RNRestart.restart();
        },
      },
    ]);
  };

  const handleDeleteAccount = async () => {
    const warningDetails =
      'This action will:\n\n' +
      '• Disconnect your Amber / Bunker signer session\n' +
      '• Permanently erase your encrypted workout vault from this device\n\n' +
      'Events already published to Nostr stay on relays.\n\n' +
      'This action CANNOT be undone!';

    showAlert('Delete Account', 'Are you sure you want to permanently delete your account?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Continue',
        style: 'destructive',
        onPress: () => {
          hideAlert();
          setTimeout(() => {
            showAlert('Final Warning', warningDetails, [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Delete Account',
                style: 'destructive',
                onPress: async () => {
                  hideAlert();
                  try {
                    const hexPubkey = await AsyncStorage.getItem('@runstr:hex_pubkey').catch(() => null);
                    // Stop GNSS immediately & wipe notifications + unencrypted tile/image disk caches
                    await aospLocationService.stopWarmupImmediately().catch(() => {});
                    if (await aospLocationService.isTracking().catch(() => false)) {
                      await aospLocationService.stopTracking().catch(() => {});
                    }
                    await spellboundWatchLinkService.clearWorkoutStats().catch(() => {});
                    await spellboundNotificationService.cancelAllNotifications().catch(() => {});
                    await encryptedVaultService.purgeTransientCaches().catch(() => {});

                    await SecureNsecStorage.clearNsec();
                    await BunkerAuthProvider.clearSession();
                    // Wipe this account's encrypted workout vault, checkpoint, local body profile, AND personal stash
                    await encryptedVaultService.deleteItem(ENCRYPTED_WORKOUTS_VAULT_KEY).catch(() => {});
                    await encryptedVaultService.deleteItem(LOCAL_BODY_PROFILE_VAULT_KEY).catch(() => {});
                    localBodyProfileService.resetCache();
                    await encryptedVaultService.deleteItem('kratos_workout_checkpoint_v2').catch(() => {});
                    if (hexPubkey) {
                      const stashKey = `kratos_stash_${hexPubkey.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 64)}`;
                      await encryptedVaultService.deleteItem(stashKey).catch(() => {});
                    }
                    LocalWorkoutStorageService.resetCache();
                    try {
                      const { appCache } = await import('../utils/cache');
                      await appCache.clear();
                    } catch {}
                    try {
                      const unifiedCache = (await import('../services/cache/UnifiedNostrCache')).default;
                      await unifiedCache.clear();
                    } catch {}
                    // Wipe this account's preferences; legacy stashes of other accounts stay untouched
                    const keys = await AsyncStorage.getAllKeys();
                    await AsyncStorage.multiRemove(
                      keys.filter((k) => !k.startsWith('local_workouts:'))
                    );
                    await SecureStore.deleteItemAsync('nwc_string').catch(() => {});
                    RNRestart.restart();
                  } catch (error) {
                    console.error('[Settings] Delete account failed:', error);
                    setTimeout(() => {
                      showAlert(
                        'Couldn’t delete account',
                        'Something went wrong. Please try again.',
                        [{ text: 'OK' }]
                      );
                    }, 100);
                  }
                },
              },
            ]);
          }, 100);
        },
      },
    ]);
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await loadSettings();
    } catch (error) {
      console.error('[SettingsScreen] Settings refresh failed:', error);
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleCopyNpub = async () => {
    if (userNpub) {
      await Clipboard.setStringAsync(userNpub);
      Toast.show({ type: 'success', text1: 'npub copied', text2: 'Your public Nostr ID is on the clipboard', position: 'top', visibilityTime: 2000 });
    }
  };

  // The agent only needs the public npub: published runs are public 1301 notes.
  const handleCopyAgentPrompt = async () => {
    if (!userNpub) return;
    await Clipboard.setStringAsync(
      `Use the runstr-fitness skill to read my runs from Nostr. My npub is ${userNpub}`
    );
    Toast.show({ type: 'success', text1: 'Copied', text2: 'Paste it to your AI agent', position: 'top', visibilityTime: 2500 });
  };

  return {
    isMetric, setUnitSystem, isDeletingAccount, signerType, userNpub,
    ttsSettings,
    showExportModal, setShowExportModal, showImportModal, setShowImportModal,
    autoBackupEnabled, lastBackupTime, isRefreshing,
    spellboundFitInstalled, spellboundWatchAlertsEnabled, spellboundWatchStreamEnabled,
    watchLinkStatus, spellboundImportedCount,
    alert, hideAlert,
    handleTTSSettingChange, handleAutoBackupToggle,
    handleSpellboundWatchAlertsToggle,
    handleSpellboundWatchStreamToggle,
    handleConnectSpellboundWatch,
    handleOpenSpellboundCompanion,
    handleRefreshWatchLinkStatus,
    handleOpenBodyProfile,
    handlePingSpellboundWatch,
    handleImportSpellboundFromClipboard,
    handleBack,
    handleSignOut, handleDeleteAccount, handleRefresh,
    handleCopyNpub, handleCopyAgentPrompt,
  };
}
