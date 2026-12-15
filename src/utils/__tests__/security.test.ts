import pako from 'pako';
import {
  ActionRateLimiter,
  isPrivateOrLocalHost,
  isSafeHttpsUrl,
  isSafeRelayWssUrl,
  safeJsonParse,
  sanitizeText,
  scrubSensitiveLogString,
  validateBunkerUri,
} from '../security';
import { parse1301Event } from '../../services/fitness/parse1301';
import { getChunkCount, MAX_BACKUP_CHUNKS, safeGunzipToString } from '../../services/backup/backupChunks';

describe('Kratos Security Hardening Primitives', () => {
  test('SSRF protection blocks loopback, RFC1918, link-local, integer/hex IPs & IPv6 mapped hosts', () => {
    const blockedHosts = [
      'localhost',
      '127.0.0.1',
      '10.0.0.1',
      '172.16.5.1',
      '192.168.1.1',
      '169.254.169.254',
      '0.0.0.0',
      '2130706433',
      '0x7f000001',
      '[::1]',
      '[::ffff:127.0.0.1]',
      '[fe80::1]',
      'printer.local',
      'metadata.internal',
    ];
    for (const h of blockedHosts) {
      expect(isPrivateOrLocalHost(h)).toBe(true);
    }
    expect(isPrivateOrLocalHost('relay.damus.io')).toBe(false);
    expect(isPrivateOrLocalHost('nos.lol')).toBe(false);
  });

  test('isSafeHttpsUrl enforces public HTTPS only and rejects credentials/cleartext/XSS schemes', () => {
    expect(isSafeHttpsUrl('https://example.com/avatar.png')).toBe(true);
    expect(isSafeHttpsUrl('http://example.com/avatar.png')).toBe(false);
    expect(isSafeHttpsUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpsUrl('file:///data/data/dev.spellboundfit.kratos/files/kratos_vault')).toBe(false);
    expect(isSafeHttpsUrl('https://127.0.0.1/secret')).toBe(false);
    expect(isSafeHttpsUrl('https://169.254.169.254/latest/meta-data')).toBe(false);
    expect(isSafeHttpsUrl('https://user:pass@example.com/img.png')).toBe(false);
  });

  test('validateBunkerUri accepts valid NIP-46 bunker:// with wss:// relays and rejects SSRF / ws://', () => {
    const pubkey = 'a'.repeat(64);
    const ok = validateBunkerUri(`bunker://${pubkey}?relay=wss%3A%2F%2Frelay.nsec.app&secret=xyz`);
    expect(ok.valid).toBe(true);
    if (ok.valid) {
      expect(ok.data.remotePubkeyHex).toBe(pubkey);
      expect(ok.data.relays).toEqual(['wss://relay.nsec.app']);
      expect(ok.data.hasSecret).toBe(true);
    }

    // Cleartext ws:// relay rejected
    expect(validateBunkerUri(`bunker://${pubkey}?relay=ws://relay.nsec.app`).valid).toBe(false);
    // Private/loopback relay SSRF rejected
    expect(validateBunkerUri(`bunker://${pubkey}?relay=wss://127.0.0.1:7777`).valid).toBe(false);
    expect(validateBunkerUri(`bunker://${pubkey}?relay=wss://192.168.1.50`).valid).toBe(false);
    // Non-bunker scheme or invalid pubkey rejected
    expect(validateBunkerUri('nsec1qqqqqqqqqqqqqqqqqqqqqq').valid).toBe(false);
    expect(validateBunkerUri('bunker://nothex?relay=wss://nos.lol').valid).toBe(false);
    expect(isSafeRelayWssUrl('wss://nos.lol')).toBe(true);
    expect(isSafeRelayWssUrl('ws://nos.lol')).toBe(false);
  });

  test('safeJsonParse strips __proto__/constructor/prototype and enforces byte cap', () => {
    const malicious = '{"name":"ok","__proto__":{"polluted":true},"constructor":{"bad":1}}';
    const parsed = safeJsonParse<Record<string, any>>(malicious, 1024);
    expect(parsed).not.toBeNull();
    expect(parsed!.name).toBe('ok');
    expect(({} as any).polluted).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(parsed, '__proto__')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(parsed, 'constructor')).toBe(false);

    // Oversized payload rejected
    const huge = JSON.stringify({ pad: 'A'.repeat(2000) });
    expect(safeJsonParse(huge, 1000)).toBeNull();
  });

  test('sanitizeText removes control chars & Trojan-Source bidi overrides; scrubSensitiveLogString redacts secrets', () => {
    const poisoned = 'Runner\u202Eevil\x00\x07Name';
    expect(sanitizeText(poisoned, 50)).toBe('RunnerevilName');

    const logLine =
      'Auth error for bunker://abc?relay=wss://x&secret=topsecret nsec1abcdefghijklmnopqrstuvwx npub1abcdefghijklmnopqrstuvwx kgcm1:YWJjZGVm {"latitude":45.46421,"longitude":9.18998}';
    const scrubbed = scrubSensitiveLogString(logLine);
    expect(scrubbed).not.toContain('topsecret');
    expect(scrubbed).not.toContain('nsec1abcd');
    expect(scrubbed).not.toContain('npub1abcd');
    expect(scrubbed).not.toContain('YWJjZGVm');
    expect(scrubbed).not.toContain('45.46421');
    expect(scrubbed).not.toContain('9.18998');
    expect(scrubbed).toContain('[REDACTED_NSEC]');
    expect(scrubbed).toContain('[REDACTED_NPUB]');
    expect(scrubbed).toContain('kgcm1:[REDACTED]');
    expect(scrubbed).toContain('[REDACTED_COORD]');
    expect(scrubbed).toContain('bunker://[REDACTED]');
  });

  test('ActionRateLimiter enforces sliding window caps', () => {
    const rl = new ActionRateLimiter();
    expect(rl.allow('pub', 2, 10_000)).toBe(true);
    expect(rl.allow('pub', 2, 10_000)).toBe(true);
    expect(rl.allow('pub', 2, 10_000)).toBe(false);
    rl.reset('pub');
    expect(rl.allow('pub', 2, 10_000)).toBe(true);
  });

  test('parse1301Event resists tag flood, algorithmic DoS, and extreme numeric overflow', () => {
    const floodTags: string[][] = [
      ['exercise', 'running'],
      ['distance', '999999999', 'km'],
      ['duration', '999999999'],
      ['elevation_gain', '99999999', 'm'],
      ['calories', '99999999'],
    ];
    for (let i = 1; i <= 5000; i++) {
      floodTags.push(['split', String(i), `00:${String(i % 60).padStart(2, '0')}:00`]);
    }

    const start = Date.now();
    const parsed = parse1301Event({
      id: 'b'.repeat(64),
      pubkey: 'c'.repeat(64),
      created_at: 1734200000,
      tags: floodTags,
    });
    const elapsedMs = Date.now() - start;

    expect(elapsedMs).toBeLessThan(200);
    expect(parsed.distance).toBeLessThanOrEqual(500_000);
    expect(parsed.duration).toBeLessThanOrEqual(604_800);
    expect(parsed.elevationGain).toBeLessThanOrEqual(30_000);
    expect(parsed.calories).toBeLessThanOrEqual(50_000);
    expect((parsed.splits?.length ?? 0)).toBeLessThanOrEqual(200);
  });

  test('safeGunzipToString blocks gzip zip bombs exceeding max decompressed byte cap', () => {
    // Highly compressible payload (~150 KB of repeated zeros compresses to < 300 bytes)
    const bombPlain = '0'.repeat(150_000);
    const bombGzip = pako.gzip(bombPlain);
    expect(bombGzip.length).toBeLessThan(500);

    // Must throw immediately when inflated size exceeds 64 KB cap
    expect(() => safeGunzipToString(bombGzip, 64_000)).toThrow(/safety limit/i);

    // Small legitimate payload inflates cleanly
    const okGzip = pako.gzip(JSON.stringify({ ok: true }));
    expect(safeGunzipToString(okGzip, 64_000)).toBe('{"ok":true}');
  });

  test('getChunkCount clamps forged giant chunk tags to MAX_BACKUP_CHUNKS (anti-OOM)', () => {
    const forgedEvent = { tags: [['chunks', '99999999']] } as any;
    expect(getChunkCount(forgedEvent)).toBe(MAX_BACKUP_CHUNKS);
    expect(getChunkCount({ tags: [['chunks', '-5']] } as any)).toBe(0);
    expect(getChunkCount({ tags: [['chunks', 'NaN']] } as any)).toBe(0);
  });
});
