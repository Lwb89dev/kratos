/**
 * customRelayStore - the user's extra relays, persisted on this device.
 *
 * Custom relays are added to the default pool in GlobalNDKService (they never
 * replace the defaults). Every read re-validates the stored list, so a bad or
 * tampered value can never reach the relay pool.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  MAX_CUSTOM_RELAYS,
  checkCustomRelayUrl,
  relayUrlKey,
  sanitizeRelayList,
} from '../../utils/relayUrl';

const STORAGE_KEY = '@runstr:custom_relays';

export type AddRelayResult =
  | { ok: true; relays: string[]; url: string }
  | { ok: false; error: string };

export async function loadCustomRelays(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw || raw.length > 16_384) return [];
    return sanitizeRelayList(JSON.parse(raw));
  } catch {
    return [];
  }
}

async function saveCustomRelays(relays: string[]): Promise<string[]> {
  const clean = sanitizeRelayList(relays);
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
  return clean;
}

/** Validate, then append. `defaults` are refused as duplicates. */
export async function addCustomRelay(
  input: string,
  defaults: readonly string[] = []
): Promise<AddRelayResult> {
  const check = checkCustomRelayUrl(input);
  if (!check.ok) return check;

  const current = await loadCustomRelays();
  const key = relayUrlKey(check.url);
  if (defaults.some((d) => relayUrlKey(d) === key)) {
    return { ok: false, error: 'That relay is already one of the default relays.' };
  }
  if (current.some((r) => relayUrlKey(r) === key)) {
    return { ok: false, error: 'That relay is already in your list.' };
  }
  if (current.length >= MAX_CUSTOM_RELAYS) {
    return { ok: false, error: `You can add up to ${MAX_CUSTOM_RELAYS} relays.` };
  }
  const relays = await saveCustomRelays([...current, check.url]);
  return { ok: true, relays, url: check.url };
}

export async function removeCustomRelay(url: string): Promise<string[]> {
  const key = relayUrlKey(url);
  const current = await loadCustomRelays();
  return saveCustomRelays(current.filter((r) => relayUrlKey(r) !== key));
}
