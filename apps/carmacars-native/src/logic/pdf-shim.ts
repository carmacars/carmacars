// The browser features the website's PDF filler (web/src/features/official-forms/pdf-update.ts) uses that the phone's
// JavaScript engine lacks: CompressionStream and DecompressionStream (zlib), and crypto.subtle AES-CBC (the publisher's
// forms are encrypted with AES-128). Installed only where they are missing, so the same filler runs on the phone and the
// registry form is filled on the phone, as it is in the browser (never on the server). Pure JavaScript: fflate and aes-js.
import { deflateSync, inflateSync, strFromU8, strToU8, unzlibSync, zlibSync } from 'fflate';
import aesjs from 'aes-js';

type Format = 'deflate' | 'deflate-raw' | 'gzip';
/** A stream pair that collects what is written and gives the whole result on the first read (all pipe() needs). */
function transform(run: (d: Uint8Array) => Uint8Array) {
  const chunks: Uint8Array[] = [];
  let closed: () => void = () => undefined;
  const done = new Promise<void>((r) => { closed = r; });
  let given = false;
  const writable = { getWriter: () => ({ write: async (c: Uint8Array) => { chunks.push(c); }, close: async () => { closed(); } }) };
  const readable = { getReader: () => ({ read: async (): Promise<{ done: boolean; value?: Uint8Array }> => {
    if (given) return { done: true };
    await done;
    given = true;
    const all = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0)); let o = 0;
    for (const c of chunks) { all.set(c, o); o += c.length; }
    return { done: false, value: run(all) };
  } }) };
  return { readable, writable };
}
class Compress { readable; writable; constructor(f: Format) { const t = transform((d) => (f === 'deflate-raw' ? deflateSync(d) : zlibSync(d))); this.readable = t.readable; this.writable = t.writable; } }
class Decompress { readable; writable; constructor(f: Format) { const t = transform((d) => (f === 'deflate-raw' ? inflateSync(d) : unzlibSync(d))); this.readable = t.readable; this.writable = t.writable; } }

const pad = (d: Uint8Array) => { const n = 16 - (d.length % 16); const o = new Uint8Array(d.length + n); o.set(d); o.fill(n, d.length); return o; };
const unpad = (d: Uint8Array) => { const n = d[d.length - 1] ?? 0; if (n < 1 || n > 16) throw new Error('The PDF could not be decrypted.'); return d.subarray(0, d.length - n); };
type Key = { raw: Uint8Array };
const bytes = (b: ArrayBuffer | Uint8Array) => (b instanceof Uint8Array ? b : new Uint8Array(b));
/** AES-CBC with PKCS#7 padding, as Web Crypto does it. */
const subtle = {
  importKey: async (_f: 'raw', k: ArrayBuffer | Uint8Array): Promise<Key> => ({ raw: bytes(k).slice() }),
  encrypt: async (a: { iv: Uint8Array }, k: Key, d: ArrayBuffer | Uint8Array) => new aesjs.ModeOfOperation.cbc(k.raw, a.iv).encrypt(pad(bytes(d))).buffer,
  decrypt: async (a: { iv: Uint8Array }, k: Key, d: ArrayBuffer | Uint8Array) => unpad(new aesjs.ModeOfOperation.cbc(k.raw, a.iv).decrypt(bytes(d))).slice().buffer
};

/** Installs what is missing; random bytes come from the given source (expo-crypto on the phone). */
export function installPdfShims(random: (a: Uint8Array) => Uint8Array, force = false): void {
  const g = globalThis as Record<string, unknown> & { crypto?: { subtle?: unknown; getRandomValues?: unknown } };
  if (force || typeof g.CompressionStream !== 'function') g.CompressionStream = Compress;
  if (force || typeof g.DecompressionStream !== 'function') g.DecompressionStream = Decompress;
  if (typeof g.TextDecoder !== 'function') g.TextDecoder = class { decode(b?: Uint8Array) { return b ? strFromU8(b) : ''; } };
  if (typeof g.TextEncoder !== 'function') g.TextEncoder = class { encode(t = '') { return strToU8(t); } };
  const c = (g.crypto ?? {}) as { subtle?: unknown; getRandomValues?: unknown };
  const next = { ...c, subtle: force || !c.subtle ? subtle : c.subtle, getRandomValues: force || typeof c.getRandomValues !== 'function' ? random : c.getRandomValues };
  Object.defineProperty(globalThis, 'crypto', { value: next, configurable: true, writable: true });
}
