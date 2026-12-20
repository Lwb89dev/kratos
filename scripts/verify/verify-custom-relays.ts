/**
 * Custom relays: Settings entry exists, the pool loads them, and only wss:// is accepted.
 * Run: npx tsx scripts/verify/verify-custom-relays.ts
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { checkCustomRelayUrl, sanitizeRelayList } from '../../src/utils/relayUrl';

const root = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
let failures = 0;
const check = (ok: boolean, msg: string) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!ok) failures++;
};

const section = read('src/components/settings/NostrPostingSection.tsx');
const card = read('src/components/settings/CustomRelaysCard.tsx');
const ndk = read('src/services/nostr/GlobalNDKService.ts');
const store = read('src/services/nostr/customRelayStore.ts');

check(section.includes('<CustomRelaysCard />'), 'Settings > Nostr renders the relay card');
check(/checkCustomRelayUrl/.test(card), 'card validates the URL before adding');
check(/applyCustomRelays\(undefined, false\)[\s\S]*instance\.connect\(/.test(ndk), 'stored relays join the pool before connect()');
check(/sanitizeRelayList\(urls \?\? \(await loadCustomRelays\(\)\)\)/.test(ndk), 'pool re-validates every URL it adds');
check(/customRelayUrls\.has\(relay\.url\)\s*\?\s*1/.test(ndk), 'custom relays: every event signature-checked');
check(!/explicitRelayUrls = /.test(ndk.split('applyCustomRelays')[1] ?? ''), 'removal does not reset the whole pool');
check(/sanitizeRelayList\(JSON\.parse\(raw\)\)/.test(store), 'stored list is re-validated on load');

check(checkCustomRelayUrl('wss://relay.example.com').ok, 'wss:// relay accepted');
check(!checkCustomRelayUrl('ws://relay.damus.io').ok, 'ws:// internet relay refused');
check(!checkCustomRelayUrl('ws://192.168.1.10:4848').ok, 'ws:// LAN relay refused');
check(!checkCustomRelayUrl('wss://169.254.169.254').ok, 'cloud-metadata address refused');
check(sanitizeRelayList(['ws://192.168.1.2', 'wss://ok.example.com']).length === 1, 'stored ws:// entry dropped');

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
