import * as secp from 'https://esm.sh/@noble/secp256k1@1.7.1';
import { sha256 } from 'https://esm.sh/@noble/hashes@1.3.2/sha256';

const NWC_TIMEOUT_MS = 30_000;
const EOSE_WAIT_MS = 250;

export interface ParsedNWC {
  walletPubkey: string;
  relay: string;
  secret: string;
}

export type NWCErrorKind = 'pre_publish' | 'wallet_error' | 'ambiguous';

export interface NWCResponse<T = Record<string, unknown>> {
  success: boolean;
  result?: T;
  error?: string;
  errorCode?: string;
  errorKind?: NWCErrorKind;
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) throw new Error('Invalid hex string');
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function parseNWCUrl(nwcUrl: string): ParsedNWC {
  const trimmed = nwcUrl.trim();
  const normalized = trimmed.replace(/^nostr\+walletconnect:\/\//, 'https://');
  const parsed = new URL(normalized);
  const walletPubkey = (parsed.hostname || parsed.pathname.replace(/^\/+/, '')).toLowerCase();
  const relay = parsed.searchParams.get('relay')?.trim() ?? '';
  const secret = (parsed.searchParams.get('secret')?.trim() ?? '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(walletPubkey)) throw new Error(`Invalid NWC wallet pubkey (length=${walletPubkey.length})`);
  if (!relay.startsWith('wss://')) throw new Error('Invalid NWC relay URL (must be wss://)');
  if (!/^[0-9a-f]{64}$/.test(secret)) throw new Error(`Invalid NWC secret format (length=${secret.length})`);
  return { walletPubkey, relay, secret };
}

export function decodeBolt11AmountSats(invoice: string): number | null {
  const lower = invoice.trim().toLowerCase();
  const sep = lower.lastIndexOf('1');
  if (sep <= 4 || sep >= lower.length - 6) return null;
  const hrp = lower.slice(0, sep);
  const match = /^lnbc(\d+)([munp])?$/.exec(hrp);
  if (!match) return null;
  const val = BigInt(match[1]);
  const unit = match[2];
  let msat: bigint;
  switch (unit) {
    case undefined: msat = val * 100_000_000_000n; break;
    case 'm': msat = val * 100_000_000n; break;
    case 'u': msat = val * 100_000n; break;
    case 'n': msat = val * 100n; break;
    case 'p': if (val % 10n !== 0n) return null; msat = val / 10n; break;
    default: return null;
  }
  if (msat <= 0n || msat % 1000n !== 0n) return null;
  const sats = msat / 1000n;
  if (sats > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(sats);
}

async function nip04Encrypt(plaintext: string, privkeyHex: string, pubkeyHex: string): Promise<string> {
  const sharedPoint = secp.getSharedSecret(privkeyHex, '02' + pubkeyHex);
  const sharedX = sharedPoint.slice(1, 33);
  const key = await crypto.subtle.importKey('raw', sharedX, { name: 'AES-CBC' }, false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(16));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, key, new TextEncoder().encode(plaintext));
  return `${bytesToBase64(new Uint8Array(encrypted))}?iv=${bytesToBase64(iv)}`;
}

async function nip04Decrypt(payload: string, privkeyHex: string, pubkeyHex: string): Promise<string> {
  const [ctB64, ivPart] = payload.split('?iv=');
  if (!ctB64 || !ivPart) throw new Error('Invalid NIP-04 payload');
  const sharedPoint = secp.getSharedSecret(privkeyHex, '02' + pubkeyHex);
  const sharedX = sharedPoint.slice(1, 33);
  const key = await crypto.subtle.importKey('raw', sharedX, { name: 'AES-CBC' }, false, ['decrypt']);
  const ct = base64ToBytes(ctB64);
  const iv = base64ToBytes(ivPart);
  const decrypted = await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, key, ct);
  return new TextDecoder().decode(decrypted);
}

export async function sendNWCRequest<T = Record<string, unknown>>(
  nwcUrl: string,
  method: string,
  params: Record<string, unknown>,
  timeoutMs = NWC_TIMEOUT_MS,
): Promise<NWCResponse<T>> {
  let parsed: ParsedNWC;
  try { parsed = parseNWCUrl(nwcUrl); } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Invalid NWC URL', errorKind: 'pre_publish' };
  }
  const { walletPubkey, relay, secret } = parsed;
  const clientPubkey = bytesToHex(secp.schnorr.getPublicKey(secret));

  const createdAt = Math.floor(Date.now() / 1000);
  const requestBody = JSON.stringify({ method, params });
  const encryptedContent = await nip04Encrypt(requestBody, secret, walletPubkey);
  const unsignedEvent = { pubkey: clientPubkey, created_at: createdAt, kind: 23194, tags: [['p', walletPubkey]], content: encryptedContent };
  const serialized = JSON.stringify([0, unsignedEvent.pubkey, unsignedEvent.created_at, unsignedEvent.kind, unsignedEvent.tags, unsignedEvent.content]);
  const requestEventId = bytesToHex(sha256(new TextEncoder().encode(serialized)));
  const sig = bytesToHex(await secp.schnorr.sign(requestEventId, secret));
  const signedEvent = { id: requestEventId, ...unsignedEvent, sig };
  const subscriptionId = `nwc_${requestEventId.slice(0, 16)}`;

  return new Promise((resolve) => {
    let settled = false;
    let published = false;
    let eoseTimer: ReturnType<typeof setTimeout> | null = null;
    const ws = new WebSocket(relay);

    const finish = (resp: NWCResponse<T>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (eoseTimer) clearTimeout(eoseTimer);
      try { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(['CLOSE', subscriptionId])); ws.close(); } catch {}
      resolve(resp);
    };

    const publishRequest = () => {
      if (published || settled || ws.readyState !== WebSocket.OPEN) return;
      published = true;
      if (eoseTimer) { clearTimeout(eoseTimer); eoseTimer = null; }
      ws.send(JSON.stringify(['EVENT', signedEvent]));
    };

    const timeout = setTimeout(() => {
      finish({ success: false, error: 'NWC request timed out', errorKind: published ? 'ambiguous' : 'pre_publish' });
    }, timeoutMs);

    ws.onopen = () => {
      ws.send(JSON.stringify(['REQ', subscriptionId, { kinds: [23195], authors: [walletPubkey], '#p': [clientPubkey], '#e': [requestEventId] }]));
      eoseTimer = setTimeout(publishRequest, EOSE_WAIT_MS);
    };

    ws.onmessage = async (msg) => {
      try {
        const data = JSON.parse(typeof msg.data === 'string' ? msg.data : '');
        if (!Array.isArray(data)) return;
        if (data[0] === 'EOSE' && data[1] === subscriptionId) { publishRequest(); return; }
        if (data[0] !== 'EVENT' || data[1] !== subscriptionId) return;
        const ev = data[2];
        if (!ev || ev.kind !== 23195) return;
        if (typeof ev.pubkey !== 'string' || ev.pubkey.toLowerCase() !== walletPubkey) return;
        const eTags: string[] = Array.isArray(ev.tags)
          ? ev.tags.filter((t: unknown) => Array.isArray(t) && t[0] === 'e' && typeof t[1] === 'string').map((t: string[]) => t[1])
          : [];
        if (!eTags.includes(requestEventId)) return;
        const decrypted = await nip04Decrypt(ev.content, secret, walletPubkey);
        const response = JSON.parse(decrypted) as { result_type?: string; result?: T; error?: { code?: string; message?: string } };
        if (response.result_type !== method) return;
        if (response.error) {
          finish({ success: false, error: response.error.message || response.error.code || 'NWC wallet error', errorCode: response.error.code, errorKind: 'wallet_error' });
          return;
        }
        finish({ success: true, result: response.result });
      } catch { /* ignore unrelated frames */ }
    };

    ws.onerror = () => { finish({ success: false, error: 'NWC WebSocket error', errorKind: published ? 'ambiguous' : 'pre_publish' }); };
    ws.onclose = () => { if (!settled) finish({ success: false, error: 'NWC WebSocket closed before response', errorKind: published ? 'ambiguous' : 'pre_publish' }); };
  });
}
