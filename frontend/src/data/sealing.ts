import { cleanKitchen, type KitchenData } from '../domain/kitchen';

/**
 * Encryption of device-sync messages (no storage access: tested in kitchen.test.ts).
 * ECDH P-256 → HKDF-SHA-256 (salt "moleats-device-sync", info: both session ids, sorted) → AES-256-GCM
 * with a random 96-bit IV and "from>to" as associated data, so a message can't be replayed in the
 * other direction or to another device. Format: "1.<z|n>.<iv>.<ciphertext>" (base64url; z = gzipped).
 */

export interface Keys {
  priv: CryptoKey;
  pub: string;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

export function toB64u(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromB64u(s: string): Uint8Array<ArrayBuffer> {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

const pairKeys = new Map<string, Promise<CryptoKey>>();

/** The AES key shared with another device (the same on both sides). */
function pairKey(mine: Keys, mySid: string, theirSid: string, theirPub: string): Promise<CryptoKey> {
  const id = `${mySid}|${theirSid}|${theirPub}|${mine.pub}`;
  let p = pairKeys.get(id);
  if (!p) {
    p = (async () => {
      const pub = await crypto.subtle.importKey('raw', fromB64u(theirPub), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
      const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, mine.priv, 256);
      const base = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
      return crypto.subtle.deriveKey(
        { name: 'HKDF', hash: 'SHA-256', salt: enc.encode('moleats-device-sync'), info: enc.encode([mySid, theirSid].sort().join('|')) },
        base,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt'],
      );
    })();
    pairKeys.set(id, p);
  }
  return p;
}

async function pipe(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> {
  const out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

export async function sealFor(data: KitchenData, mine: Keys, from: string, to: string, theirPub: string): Promise<string> {
  const key = await pairKey(mine, from, to, theirPub);
  let bytes: Uint8Array<ArrayBuffer> = enc.encode(JSON.stringify({ v: 1, data }));
  let flag = 'n';
  if (typeof CompressionStream === 'function') {
    bytes = await pipe(bytes, new CompressionStream('gzip'));
    flag = 'z';
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(`${from}>${to}`) }, key, bytes);
  return `1.${flag}.${toB64u(iv)}.${toB64u(new Uint8Array(ct))}`;
}

export async function openFrom(msg: string, mine: Keys, from: string, to: string, theirPub: string): Promise<KitchenData> {
  const [v, flag, iv, ct] = msg.split('.');
  if (v !== '1' || !iv || !ct || (flag !== 'z' && flag !== 'n')) throw new Error('format');
  const key = await pairKey(mine, to, from, theirPub);
  const plain = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64u(iv), additionalData: enc.encode(`${from}>${to}`) }, key, fromB64u(ct)),
  );
  const bytes = flag === 'z' ? await pipe(plain, new DecompressionStream('gzip')) : plain;
  const parsed = JSON.parse(dec.decode(bytes));
  if (parsed?.v !== 1) throw new Error('version');
  return cleanKitchen(parsed.data);
}

/* ---------- device names ---------- */

/** "Firefox · Linux", "Safari · iPhone", "App · Android". */
export function guessDeviceName(ua = navigator.userAgent, standalone = matchMedia('(display-mode: standalone)').matches): string {
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /CrOS/.test(ua) ? 'ChromeOS'
    : /Macintosh|Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
  const browser = standalone ? 'App' : /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet'
    : /Firefox\/|FxiOS/.test(ua) ? 'Firefox' : /Chrome\/|CriOS/.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  return os ? `${browser} · ${os}` : browser;
}
