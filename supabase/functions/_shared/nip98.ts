import * as secp from 'https://esm.sh/@noble/secp256k1@1.7.1';
import { sha256 } from 'https://esm.sh/@noble/hashes@1.3.2/sha256';
import { nip19 } from 'https://esm.sh/nostr-tools@2.7.2';
import { bytesToHex } from './nwc.ts';

const MAX_EVENT_AGE_SECONDS = 60;
const MAX_REPLAY_CACHE_SIZE = 10_000;
const HEX64_RE = /^[0-9a-f]{64}$/;
const HEX128_RE = /^[0-9a-f]{128}$/;

const seenEventIds = new Map<string, number>();

export interface Nip98VerifyResult {
  ok: boolean;
  pubkey?: string;
  npub?: string;
  eventId?: string;
  error?: string;
}

export function canonicalFunctionUrl(functionName: string): string {
  const base = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '');
  if (!base.startsWith('https://')) throw new Error('SUPABASE_URL must be configured as an https:// public URL');
  return `${base}/functions/v1/${functionName}`;
}

export function npubToHex(npubOrHex: string): string | null {
  if (typeof npubOrHex !== 'string') return null;
  const trimmed = npubOrHex.trim();
  if (HEX64_RE.test(trimmed.toLowerCase())) return trimmed.toLowerCase();
  try {
    const decoded = nip19.decode(trimmed);
    if (decoded.type !== 'npub' || typeof decoded.data !== 'string') return null;
    const hex = decoded.data.toLowerCase();
    return HEX64_RE.test(hex) ? hex : null;
  } catch { return null; }
}

export function hexToNpub(hex: string): string | null {
  if (typeof hex !== 'string') return null;
  const normalized = hex.trim().toLowerCase();
  if (!HEX64_RE.test(normalized)) return null;
  try { return nip19.npubEncode(normalized); } catch { return null; }
}

function decodeBase64Utf8(b64: string): string {
  const binary = atob(b64.trim());
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function pruneReplayCache(nowSec: number): void {
  for (const [id, exp] of seenEventIds) { if (exp <= nowSec) seenEventIds.delete(id); }
  while (seenEventIds.size > MAX_REPLAY_CACHE_SIZE) {
    const oldest = seenEventIds.keys().next().value;
    if (!oldest) break;
    seenEventIds.delete(oldest);
  }
}

export async function verifyNip98(params: {
  req: Request;
  functionName: string;
  expectedMethod: string;
  rawBody: string | null;
}): Promise<Nip98VerifyResult> {
  const { req, functionName, expectedMethod, rawBody } = params;
  const xSig = req.headers.get('X-Nostr-Signature')?.trim() ?? '';
  const auth = req.headers.get('Authorization')?.trim() ?? '';
  let b64Event: string | null = null;
  if (xSig.startsWith('Nostr ')) b64Event = xSig.slice(6).trim();
  else if (auth.startsWith('Nostr ')) b64Event = auth.slice(6).trim();
  if (!b64Event) return { ok: false, error: 'missing_nip98_header' };

  let event: {
    id?: unknown; pubkey?: unknown; created_at?: unknown;
    kind?: unknown; tags?: unknown; content?: unknown; sig?: unknown;
  };
  try { event = JSON.parse(decodeBase64Utf8(b64Event)); } catch { return { ok: false, error: 'malformed_nip98_encoding' }; }

  if (!event || typeof event !== 'object' || typeof event.id !== 'string' || typeof event.pubkey !== 'string' ||
      typeof event.sig !== 'string' || typeof event.created_at !== 'number' || !Number.isInteger(event.created_at) ||
      event.kind !== 27235 || typeof event.content !== 'string' || !Array.isArray(event.tags)) {
    return { ok: false, error: 'invalid_nip98_structure' };
  }

  const eventId = event.id.toLowerCase();
  const pubkey = event.pubkey.toLowerCase();
  const sig = event.sig.toLowerCase();
  if (!HEX64_RE.test(eventId) || !HEX64_RE.test(pubkey) || !HEX128_RE.test(sig)) {
    return { ok: false, error: 'invalid_nip98_hex_fields' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - event.created_at) > MAX_EVENT_AGE_SECONDS) return { ok: false, error: 'nip98_timestamp_out_of_window' };

  pruneReplayCache(nowSec);
  if (seenEventIds.has(eventId)) return { ok: false, error: 'nip98_replay_detected' };

  let expectedUrl: string;
  try { expectedUrl = canonicalFunctionUrl(functionName); } catch { return { ok: false, error: 'server_url_misconfigured' }; }

  const tags = event.tags as unknown[];
  const findTag = (name: string): string | null => {
    for (const t of tags) { if (Array.isArray(t) && t[0] === name && typeof t[1] === 'string') return t[1]; }
    return null;
  };

  const uTag = findTag('u');
  const methodTag = findTag('method');
  if (uTag !== expectedUrl) return { ok: false, error: 'nip98_url_mismatch' };
  if (!methodTag || methodTag.toUpperCase() !== expectedMethod.toUpperCase()) return { ok: false, error: 'nip98_method_mismatch' };

  if (rawBody !== null && rawBody.length > 0) {
    const payloadTag = findTag('payload')?.toLowerCase();
    const expectedHash = bytesToHex(sha256(new TextEncoder().encode(rawBody)));
    if (!payloadTag || payloadTag !== expectedHash) return { ok: false, error: 'nip98_payload_hash_mismatch' };
  }

  const serialized = JSON.stringify([0, pubkey, event.created_at, event.kind, event.tags, event.content]);
  const computedId = bytesToHex(sha256(new TextEncoder().encode(serialized)));
  if (computedId !== eventId) return { ok: false, error: 'nip98_id_mismatch' };

  let sigValid = false;
  try { sigValid = await secp.schnorr.verify(sig, eventId, pubkey); } catch { sigValid = false; }
  if (!sigValid) return { ok: false, error: 'nip98_invalid_signature' };

  const npub = hexToNpub(pubkey);
  if (!npub) return { ok: false, error: 'nip98_npub_encode_failed' };

  seenEventIds.set(eventId, nowSec + MAX_EVENT_AGE_SECONDS);
  return { ok: true, pubkey, npub, eventId };
}
