import {
  MAX_CUSTOM_RELAYS,
  checkCustomRelayUrl,
  classifyRelayHost,
  sanitizeRelayList,
} from '../relayUrl';

const ok = (raw: string) => {
  const r = checkCustomRelayUrl(raw);
  if (!r.ok) throw new Error(`expected ok for ${raw}: ${r.error}`);
  return r;
};
const rejected = (raw: unknown) => expect(checkCustomRelayUrl(raw).ok).toBe(false);

describe('checkCustomRelayUrl', () => {
  it('accepts wss relays and normalizes them', () => {
    expect(ok('  wss://Relay.Example.com/  ').url).toBe('wss://relay.example.com');
    expect(ok('wss://relay.example.com:8443/nostr').url).toBe('wss://relay.example.com:8443/nostr');
    expect(ok('wss://umbrel.local').url).toBe('wss://umbrel.local');
    expect(ok('wss://192.168.1.10:4848').url).toBe('wss://192.168.1.10:4848');
  });

  it('refuses unencrypted ws:// everywhere, LAN included', () => {
    for (const url of [
      'ws://relay.damus.io',
      'WS://relay.damus.io',
      'ws://localhost:7777',
      'ws://127.0.0.1:4848',
      'ws://192.168.1.10:4848',
      'ws://umbrel.local:4848',
      'ws://[::1]:7777',
    ]) {
      rejected(url);
    }
    expect(sanitizeRelayList(['ws://192.168.1.10'])).toEqual([]);
  });

  it('refuses hosts that are never a relay', () => {
    rejected('wss://0.0.0.0:7777');
    rejected('wss://169.254.169.254');
    rejected('wss://224.0.0.1');
    rejected('wss://[::ffff:127.0.0.1]');
    rejected('wss://[fe80::1]');
    rejected('wss://myrelay');
    rejected('wss://relay.123');
  });

  it('normalizes numeric IPv4 shorthand before classifying it', () => {
    // WHATWG parses 2130706433 as 127.0.0.1 and 0xA9FEA9FE as 169.254.169.254
    expect(ok('wss://2130706433').url).toBe('wss://127.0.0.1');
    rejected('wss://0xA9FEA9FE');
  });

  it('refuses other schemes, credentials, query, fragment and junk', () => {
    rejected('https://relay.example.com');
    rejected('relay.example.com');
    rejected('javascript:alert(1)');
    rejected('wss://user:pass@relay.example.com');
    rejected('wss://relay.example.com/?x=1');
    rejected('wss://relay.example.com/#frag');
    rejected('wss://relay.exa mple.com');
    rejected('wss://relay.example.com/\u202Eevil');
    rejected('wss://relay.example.com/a\nb');
    rejected(`wss://${'a'.repeat(260)}.com`);
    rejected('');
    rejected(null);
    rejected(42);
  });
});

describe('classifyRelayHost', () => {
  it('splits public, local and blocked', () => {
    expect(classifyRelayHost('relay.damus.io')).toBe('public');
    expect(classifyRelayHost('192.168.0.1')).toBe('local');
    expect(classifyRelayHost('.local')).toBe('blocked');
    expect(classifyRelayHost('')).toBe('blocked');
  });
});

describe('sanitizeRelayList', () => {
  it('drops invalid entries and duplicates, and caps the list', () => {
    expect(sanitizeRelayList('nope')).toEqual([]);
    expect(
      sanitizeRelayList(['wss://a.example.com', 'WSS://A.example.com/', 'ws://evil.com', 7, 'wss://192.168.1.2'])
    ).toEqual(['wss://a.example.com', 'wss://192.168.1.2']);
    const many = Array.from({ length: 20 }, (_, i) => `wss://r${i}.example.com`);
    expect(sanitizeRelayList(many)).toHaveLength(MAX_CUSTOM_RELAYS);
  });
});
