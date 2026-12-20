/**
 * Custom relay URL validation (pure, no RN/NDK imports — unit-testable).
 *
 * Rules:
 * - Only encrypted `wss://` relays. Unencrypted `ws://` is refused everywhere,
 *   LAN included (Android release builds also block cleartext traffic).
 * - A host on the local network (localhost, 10/8, 172.16/12, 192.168/16,
 *   100.64/10, ::1, fc00::/7, *.local / *.lan / *.home.arpa) is accepted over
 *   wss:// — it still needs a certificate the system trusts to connect.
 * - Hosts that are never a relay (0.0.0.0, link-local / cloud-metadata
 *   169.254.0.0/16, multicast, IPv4-mapped IPv6, unspecified ::) are refused.
 * - No credentials, query string, fragment, whitespace or control characters.
 */

export const MAX_CUSTOM_RELAYS = 10;
const MAX_RELAY_URL_LENGTH = 256;

export type RelayHostKind = 'public' | 'local' | 'blocked';

export type RelayUrlCheck =
  | { ok: true; url: string }
  | { ok: false; error: string };

const LOCAL_SUFFIXES = ['.local', '.lan', '.home.arpa', '.localhost'];

function classifyIPv4(host: string): RelayHostKind | null {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  const [a, b, c, d] = m.slice(1).map(Number);
  if ([a, b, c, d].some((n) => n > 255)) return 'blocked';
  if (a === 0) return 'blocked'; // 0.0.0.0/8 "this network"
  if (a === 169 && b === 254) return 'blocked'; // link-local / cloud metadata
  if (a >= 224) return 'blocked'; // multicast + reserved + broadcast
  if (a === 127 || a === 10) return 'local';
  if (a === 172 && b >= 16 && b <= 31) return 'local';
  if (a === 192 && b === 168) return 'local';
  if (a === 100 && b >= 64 && b <= 127) return 'local'; // CGNAT / Tailscale
  return 'public';
}

function classifyIPv6(host: string): RelayHostKind {
  if (host === '::1') return 'local';
  if (host === '::' || host.startsWith('::ffff:')) return 'blocked';
  if (/^f[cd][0-9a-f]{0,2}:/.test(host)) return 'local'; // fc00::/7 unique-local
  if (/^fe[89ab][0-9a-f]?:/.test(host)) return 'blocked'; // link-local needs a zone id
  if (/^ff[0-9a-f]{0,2}:/.test(host)) return 'blocked'; // multicast
  return 'public';
}

/** Classify a hostname (as normalized by the WHATWG URL parser). */
export function classifyRelayHost(rawHost: string): RelayHostKind {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return 'blocked';
  if (host.includes(':')) return classifyIPv6(host);

  const v4 = classifyIPv4(host);
  if (v4) return v4;

  if (host === 'localhost') return 'local';
  if (LOCAL_SUFFIXES.some((s) => host.endsWith(s) && host.length > s.length)) {
    return 'local';
  }
  // Single-label names ("myrelay") depend on the network's search domain;
  // numeric-only TLDs are malformed IPs. Ask for an IP or a .local name.
  const labels = host.split('.');
  if (labels.length < 2 || labels.some((l) => l.length === 0)) return 'blocked';
  if (/^\d+$/.test(labels[labels.length - 1])) return 'blocked';
  return 'public';
}

/** Validate and normalize a relay URL typed by the user. */
export function checkCustomRelayUrl(raw: unknown): RelayUrlCheck {
  if (typeof raw !== 'string') return { ok: false, error: 'Enter a relay URL.' };
  const input = raw.trim();
  if (!input) return { ok: false, error: 'Enter a relay URL.' };
  if (input.length > MAX_RELAY_URL_LENGTH) {
    return { ok: false, error: 'That URL is too long.' };
  }
  // eslint-disable-next-line no-control-regex
  if (/[\s\x00-\x1F\x7F\u202A-\u202E\u2066-\u2069]/.test(input)) {
    return { ok: false, error: 'The URL contains spaces or invalid characters.' };
  }
  if (/^ws:\/\//i.test(input)) {
    return { ok: false, error: 'Unencrypted ws:// relays are not supported. Use wss://.' };
  }
  if (!/^wss:\/\//i.test(input)) {
    return { ok: false, error: 'Relay URLs start with wss://.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    return { ok: false, error: 'That is not a valid relay URL.' };
  }

  if (parsed.protocol.toLowerCase() !== 'wss:') {
    return { ok: false, error: 'Relay URLs start with wss://.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Relay URLs cannot contain a username or password.' };
  }
  if (parsed.search || parsed.hash || input.includes('?') || input.includes('#')) {
    return { ok: false, error: 'Relay URLs cannot contain ? or #.' };
  }

  const kind = classifyRelayHost(parsed.hostname);
  if (kind === 'blocked') {
    return {
      ok: false,
      error: 'That host cannot be used as a relay. Use a domain name, a LAN IP (e.g. 192.168.1.10) or a .local name.',
    };
  }
  const host = parsed.host.toLowerCase(); // includes a non-default port, IPv6 brackets
  const path = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
  return { ok: true, url: `wss://${host}${path}` };
}

/** Comparison key: relay URLs equal up to case and a trailing slash. */
export function relayUrlKey(url: string): string {
  return url.trim().toLowerCase().replace(/\/+$/, '');
}

/**
 * Re-validate a stored list (storage is untrusted: older versions, tampering).
 * Drops invalid entries and duplicates, keeps order, caps at MAX_CUSTOM_RELAYS.
 */
export function sanitizeRelayList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const check = checkCustomRelayUrl(item);
    if (!check.ok) continue;
    const key = relayUrlKey(check.url);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(check.url);
    if (out.length >= MAX_CUSTOM_RELAYS) break;
  }
  return out;
}
