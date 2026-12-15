/**
 * Kratos Security Hardening Primitives
 *
 * Pure TypeScript defensive utilities (zero RN/NDK imports — 100% unit-testable):
 * - Anti-SSRF URL validation (HTTPS-only / WSS-only, blocks private/loopback/link-local hosts)
 * - Prototype-pollution-safe bounded JSON parsing (`safeJsonParse`)
 * - Control-char & Trojan-Source bidi-override text sanitization (`sanitizeText`)
 * - Nostr hex pubkey / event id / signature validation & NIP-46 bunker URI validation
 * - Token-bucket / cooldown RateLimiter to prevent relay floods & self-DoS
 */

const HEX_64_REGEX = /^[0-9a-f]{64}$/i;
const HEX_128_REGEX = /^[0-9a-f]{128}$/i;

// Control characters (excluding \t, \n, \r) + Unicode Bidirectional Override chars (Trojan Source)
// eslint-disable-next-line no-control-regex
const UNSAFE_TEXT_CHARS = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F\u202A-\u202E\u2066-\u2069]/g;

/**
 * Check if a hostname or IP literal points to a private, loopback, link-local,
 * carrier-grade NAT, or local-network destination (SSRF protection).
 */
export function isPrivateOrLocalHost(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;

  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.localhost') ||
    host.endsWith('.internal') ||
    host.endsWith('.arpa') ||
    host.endsWith('.lan') ||
    host.endsWith('.home')
  ) {
    return true;
  }

  // IPv6 private/link-local/mapped-IPv4 ranges (fc00::/7, fe80::/10, ::ffff:...)
  if (host.includes(':')) {
    if (
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe8') ||
      host.startsWith('fe9') ||
      host.startsWith('fea') ||
      host.startsWith('feb') ||
      host.startsWith('::ffff:') ||
      host.startsWith('0:')
    ) {
      return true;
    }
    return false;
  }

  // IPv4 literal check (also rejects octal/hex/decimal-integer shorthand like 2130706433 or 0x7f000001)
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) {
    return true;
  }

  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    const [c, d] = [Number(ipv4Match[3]), Number(ipv4Match[4])];
    if ([a, b, c, d].some((n) => n < 0 || n > 255)) return true;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // Link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // Multicast / reserved
  }

  return false;
}

/**
 * Strictly validate an external HTTPS URL (rejects http://, javascript:, data:, file:, SSRF hosts).
 */
export function isSafeHttpsUrl(rawUrl: string | undefined | null, maxLen = 512): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0 || trimmed.length > maxLen) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (isPrivateOrLocalHost(parsed.hostname)) return false;
    return parsed.hostname.includes('.');
  } catch {
    return false;
  }
}

/**
 * Strictly validate a Nostr relay WebSocket URL (`wss://` only, zero SSRF / cleartext `ws://`).
 */
export function isSafeRelayWssUrl(rawUrl: string | undefined | null, maxLen = 256): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0 || trimmed.length > maxLen) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'wss:') return false;
    if (parsed.username || parsed.password) return false;
    if (isPrivateOrLocalHost(parsed.hostname)) return false;
    return parsed.hostname.includes('.');
  } catch {
    return false;
  }
}

export interface ValidatedBunkerUri {
  normalizedUri: string;
  remotePubkeyHex: string;
  relays: string[];
  hasSecret: boolean;
}

/**
 * Validate a NIP-46 `bunker://<64-hex-pubkey>?relay=wss://...&secret=...` URI.
 * Rejects cleartext `ws://` relays, private/loopback relays, and malformed pubkeys.
 */
export function validateBunkerUri(raw: string): { valid: true; data: ValidatedBunkerUri } | { valid: false; error: string } {
  if (!raw || typeof raw !== 'string') {
    return { valid: false, error: 'Please paste a bunker:// connection URI.' };
  }
  const trimmed = raw.trim();
  if (trimmed.length > 2048) {
    return { valid: false, error: 'Bunker URI is too long.' };
  }
  if (!trimmed.toLowerCase().startsWith('bunker://')) {
    return { valid: false, error: 'URI must start with bunker://' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Malformed bunker:// URI.' };
  }

  const remotePubkeyHex = (parsed.hostname || parsed.pathname.replace(/^\/+/, '')).toLowerCase();
  if (!HEX_64_REGEX.test(remotePubkeyHex)) {
    return { valid: false, error: 'Bunker URI must contain a valid 64-char hex remote signer pubkey.' };
  }

  const rawRelays = parsed.searchParams.getAll('relay');
  if (rawRelays.length === 0) {
    return { valid: false, error: 'Bunker URI must specify at least one wss:// relay parameter.' };
  }
  if (rawRelays.length > 8) {
    return { valid: false, error: 'Too many relays in bunker URI (max 8).' };
  }

  const validRelays: string[] = [];
  for (const r of rawRelays) {
    if (!isSafeRelayWssUrl(r)) {
      return {
        valid: false,
        error: `Rejected unsafe relay URL "${r}". Only public wss:// relays are allowed.`,
      };
    }
    validRelays.push(r.trim());
  }

  const secret = parsed.searchParams.get('secret');
  return {
    valid: true,
    data: {
      normalizedUri: trimmed,
      remotePubkeyHex,
      relays: validRelays,
      hasSecret: !!secret && secret.length > 0,
    },
  };
}

/**
 * Strip control characters and Unicode bidirectional override attacks, and bound length.
 */
export function sanitizeText(input: unknown, maxLen = 280): string {
  if (typeof input !== 'string') return '';
  return input.replace(UNSAFE_TEXT_CHARS, '').trim().slice(0, maxLen);
}

/**
 * Prototype-pollution-safe and size-bounded JSON parser for untrusted inputs
 * (clipboard imports, relay metadata, deep links).
 */
export function safeJsonParse<T = unknown>(raw: string, maxBytes = 65_536): T | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > maxBytes) {
    return null;
  }
  try {
    return JSON.parse(raw, (key, value) => {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        return undefined;
      }
      return value;
    }) as T;
  } catch {
    return null;
  }
}

export function isValidHex64(val: unknown): val is string {
  return typeof val === 'string' && HEX_64_REGEX.test(val);
}

export function isValidSignatureHex(val: unknown): val is string {
  return typeof val === 'string' && HEX_128_REGEX.test(val);
}

/**
 * Scrub sensitive secrets, ciphertexts, Nostr keys, and GPS coordinates
 * before writing diagnostic warnings/errors to logcat.
 */
export function scrubSensitiveLogString(input: string): string {
  return input
    .replace(/nsec1[0-9a-z]{20,}/gi, '[REDACTED_NSEC]')
    .replace(/npub1[0-9a-z]{20,}/gi, '[REDACTED_NPUB]')
    .replace(/kgcm1:[A-Za-z0-9+/=_-]+/g, 'kgcm1:[REDACTED]')
    .replace(/bunker:\/\/[^\s"'`]+/gi, 'bunker://[REDACTED]')
    .replace(/nostr\+walletconnect:\/\/[^\s"'`]+/gi, 'nwc://[REDACTED]')
    .replace(/secret=[A-Za-z0-9._~%-]+/gi, 'secret=[REDACTED]')
    .replace(/("(?:lat|latitude|lon|lng|longitude)"\s*:\s*)-?\d+(?:\.\d+)?/gi, '$1[REDACTED_COORD]')
    .replace(/\b((?:lat|latitude|lon|lng|longitude)\s*[=:]\s*)-?\d+(?:\.\d+)?/gi, '$1[REDACTED_COORD]');
}

/**
 * Simple in-memory sliding-window rate limiter to mitigate DoS / relay flooding / UI spam.
 */
export class ActionRateLimiter {
  private hits = new Map<string, number[]>();

  /**
   * Returns true if the action is allowed, false if rate-limited.
   */
  allow(bucketKey: string, maxCalls: number, windowMs: number): boolean {
    const now = Date.now();
    const cutoff = now - windowMs;
    const prev = this.hits.get(bucketKey) ?? [];
    const recent = prev.filter((ts) => ts > cutoff);
    if (recent.length >= maxCalls) {
      this.hits.set(bucketKey, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(bucketKey, recent);
    return true;
  }

  reset(bucketKey?: string): void {
    if (bucketKey) {
      this.hits.delete(bucketKey);
    } else {
      this.hits.clear();
    }
  }
}

export const securityRateLimiter = new ActionRateLimiter();
