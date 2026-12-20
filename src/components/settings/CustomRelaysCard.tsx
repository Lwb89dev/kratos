/**
 * CustomRelaysCard - "Your relays" inside the Nostr settings accordion.
 *
 * Extra relays are added on top of the default ones. Encrypted wss:// only:
 * ws:// is refused. Validation lives in utils/relayUrl.ts and is repeated by
 * the store and by GlobalNDKService before anything reaches the pool.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Toast from 'react-native-toast-message';
import { theme } from '../../styles/theme';
import { settingsStyles } from '../../screens/settingsStyles';
import { GlobalNDKService } from '../../services/nostr/GlobalNDKService';
import {
  addCustomRelay,
  loadCustomRelays,
  removeCustomRelay,
} from '../../services/nostr/customRelayStore';
import { MAX_CUSTOM_RELAYS, checkCustomRelayUrl } from '../../utils/relayUrl';

const STATUS_REFRESH_MS = 3000;

export const CustomRelaysCard: React.FC = () => {
  const [relays, setRelays] = useState<string[]>([]);
  const [status, setStatus] = useState<Record<string, boolean>>({});
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);

  const refreshStatus = useCallback(() => {
    setStatus(GlobalNDKService.getCustomRelayStatus());
  }, []);

  useEffect(() => {
    loadCustomRelays().then(setRelays);
    refreshStatus();
    const timer = setInterval(refreshStatus, STATUS_REFRESH_MS);
    return () => clearInterval(timer);
  }, [refreshStatus]);

  const showError = (message: string) =>
    Toast.show({ type: 'error', text1: 'Relay not added', text2: message, position: 'top' });

  const onAdd = async () => {
    if (busy) return;
    const check = checkCustomRelayUrl(input);
    if (!check.ok) {
      showError(check.error);
      return;
    }

    setBusy(true);
    try {
      const result = await addCustomRelay(input, GlobalNDKService.getDefaultRelays());
      if (!result.ok) {
        showError(result.error);
        return;
      }
      setRelays(result.relays);
      setInput('');
      await GlobalNDKService.applyCustomRelays(result.relays);
      refreshStatus();
      Toast.show({ type: 'success', text1: 'Relay added', text2: result.url, position: 'top' });
    } catch {
      showError('Could not save the relay. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const onRemove = async (url: string) => {
    try {
      const next = await removeCustomRelay(url);
      setRelays(next);
      await GlobalNDKService.applyCustomRelays(next);
      refreshStatus();
    } catch {
      Toast.show({ type: 'error', text1: 'Could not remove the relay', position: 'top' });
    }
  };

  return (
    <View style={styles.container}>
      <Text style={settingsStyles.settingTitle}>Your relays</Text>
      <Text style={[settingsStyles.settingSubtitle, styles.subtitle]}>
        Added on top of the default relays. Your published runs and encrypted backup also go
        here. Encrypted wss:// relays only.
      </Text>

      {relays.map((url) => {
        const connected = status[url];
        return (
          <View key={url} style={styles.row}>
            <View
              style={[
                styles.dot,
                { backgroundColor: connected ? theme.colors.success : theme.colors.statusDot },
              ]}
            />
            <View style={styles.rowText}>
              <Text style={styles.url} numberOfLines={1}>
                {url}
              </Text>
              <Text style={styles.meta}>{connected ? 'Connected' : 'Not connected'}</Text>
            </View>
            <TouchableOpacity
              onPress={() => onRemove(url)}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityLabel={`Remove relay ${url}`}
            >
              <Ionicons name="trash-outline" size={18} color={theme.colors.textMuted} />
            </TouchableOpacity>
          </View>
        );
      })}

      {relays.length < MAX_CUSTOM_RELAYS && (
        <View style={styles.inputRow}>
          <TextInput
            style={styles.input}
            value={input}
            onChangeText={setInput}
            placeholder="wss://relay.example.com"
            placeholderTextColor={theme.colors.textDark}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            returnKeyType="done"
            maxLength={256}
            onSubmitEditing={onAdd}
          />
          <TouchableOpacity
            onPress={onAdd}
            disabled={busy || input.trim().length === 0}
            accessibilityLabel="Add relay"
          >
            <Ionicons
              name="add-circle"
              size={28}
              color={busy || !input.trim() ? theme.colors.textDark : theme.colors.orangeBright}
            />
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  subtitle: {
    marginTop: 4,
    marginBottom: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  rowText: {
    flex: 1,
  },
  url: {
    fontSize: 13,
    color: theme.colors.text,
    fontFamily: 'monospace',
  },
  meta: {
    fontSize: 12,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 8,
  },
  input: {
    flex: 1,
    backgroundColor: theme.colors.surface,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: theme.colors.text,
    fontFamily: 'monospace',
  },
});
