// REQ (photo metadata): every photo and cutout the site stores carries its own metadata inside the file: a title, a
// description (what the picture shows), keywords and the rights line, as XMP (read by Google, Bing, Photoshop and the
// platforms) and, in a JPEG, also as EXIF (ImageDescription, Artist, Copyright). Pure bytes in, bytes out: no sharp and no
// Node APIs, so it runs in the Worker and on the company server. Putting it twice gives the same file (the block this module
// wrote is removed first), which is what lets the backfill run again safely.
// REQ-1393: the way a phone says its photo must be turned (the EXIF orientation) is kept; dropping it showed the photo on its side.

import { exifOrientation, imageSize } from '../drive-import/image-size.ts';

export interface PhotoMeta { title: string; description: string; keywords: string[]; creator: string; rights: string }

const te = new TextEncoder();
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function xmpPacket(m: PhotoMeta): Uint8Array {
  const alt = (t: string) => `<rdf:Alt><rdf:li xml:lang="x-default">${esc(t)}</rdf:li></rdf:Alt>`;
  const xml = `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">`
    + `<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/" xmlns:xmpRights="http://ns.adobe.com/xap/1.0/rights/">`
    + `<dc:title>${alt(m.title)}</dc:title><dc:description>${alt(m.description)}</dc:description>`
    + `<dc:creator><rdf:Seq><rdf:li>${esc(m.creator)}</rdf:li></rdf:Seq></dc:creator>`
    + `<dc:rights>${alt(m.rights)}</dc:rights>`
    + `<dc:subject><rdf:Bag>${m.keywords.map((k) => `<rdf:li>${esc(k)}</rdf:li>`).join('')}</rdf:Bag></dc:subject>`
    + `<photoshop:Headline>${esc(m.title)}</photoshop:Headline><xmpRights:Marked>True</xmpRights:Marked>`
    + `</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
  return te.encode(xml);
}

const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};
const ascii = (s: string) => te.encode(s);
const be16 = (n: number) => new Uint8Array([(n >> 8) & 255, n & 255]);
const be32 = (n: number) => new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const le32 = (n: number) => new Uint8Array([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]);
const startsWith = (b: Uint8Array, at: number, s: string) => { for (let i = 0; i < s.length; i++) if (b[at + i] !== s.charCodeAt(i)) return false; return true; };

// ---- EXIF (JPEG and WebP): big-endian TIFF with ImageDescription (0x010e), Artist (0x013b), Copyright (0x8298)
export function exifBlock(m: PhotoMeta, orientation = 1): Uint8Array {
  const items: Array<[number, Uint8Array]> = [
    [0x010e, te.encode(`${m.description}\0`)],
    [0x013b, te.encode(`${m.creator}\0`)],
    [0x8298, te.encode(`${m.rights}\0`)]
  ];
  const turned = orientation > 1 ? 1 : 0;
  const head = 8, dir = 2 + (items.length + turned) * 12 + 4;
  let off = head + dir;
  const entries: Uint8Array[] = [], data: Uint8Array[] = [];
  for (const [tag, v] of items) {
    if (turned && entries.length === 1) entries.push(concat([be16(0x0112), be16(3), be32(1), be16(orientation), be16(0)])); // tags go in rising order
    entries.push(concat([be16(tag), be16(2), be32(v.length), v.length <= 4 ? concat([v, new Uint8Array(4 - v.length)]) : be32(off)]));
    if (v.length > 4) { data.push(v); off += v.length + (v.length % 2); if (v.length % 2) data.push(new Uint8Array(1)); }
  }
  return concat([ascii('MM'), be16(0x2a), be32(8), be16(items.length + turned), ...entries, be32(0), ...data]);
}

// ---- JPEG: our XMP and EXIF segments go right after SOI; any XMP/EXIF segment already there is dropped first
const XMP_ID = 'http://ns.adobe.com/xap/1.0/\0';
function jpegWith(b: Uint8Array, m: PhotoMeta): Uint8Array {
  const parts: Uint8Array[] = [new Uint8Array([0xff, 0xd8])];
  const seg = (id: Uint8Array, body: Uint8Array) => concat([new Uint8Array([0xff, 0xe1]), be16(id.length + body.length + 2), id, body]);
  parts.push(seg(ascii('Exif\0\0'), exifBlock(m, imageSize(b)?.orientation)), seg(ascii(XMP_ID), xmpPacket(m)));
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff) {
    const marker = b[i + 1]!;
    if (marker === 0xda || marker === 0xd9) break;
    const len = (b[i + 2]! << 8) | b[i + 3]!;
    if (len < 2 || i + 2 + len > b.length) return b;
    const isOurs = marker === 0xe1 && (startsWith(b, i + 4, XMP_ID) || startsWith(b, i + 4, 'Exif\0\0'));
    if (!isOurs) parts.push(b.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  parts.push(b.subarray(i));
  return concat(parts);
}

// ---- PNG: an iTXt chunk "XML:com.adobe.xmp" (and a plain Title and Description) before the first IDAT
let crcTable: Uint32Array | undefined;
function crc32(b: Uint8Array): number {
  if (!crcTable) { crcTable = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; } }
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]!) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const pngChunk = (type: string, body: Uint8Array) => { const tb = concat([ascii(type), body]); return concat([be32(body.length), tb, be32(crc32(tb))]); };
const latin = (s: string) => ascii(s.replace(/[^\x20-\x7e]/g, '?'));
function pngWith(b: Uint8Array, m: PhotoMeta): Uint8Array {
  const sig = 8;
  const parts: Uint8Array[] = [b.subarray(0, sig)];
  const ours = [
    pngChunk('iTXt', concat([ascii('XML:com.adobe.xmp'), new Uint8Array([0, 0, 0, 0, 0]), xmpPacket(m)])),
    pngChunk('tEXt', concat([ascii('Title'), new Uint8Array([0]), latin(m.title)])),
    pngChunk('tEXt', concat([ascii('Description'), new Uint8Array([0]), latin(m.description)]))
  ];
  let i = sig, placed = false;
  while (i + 12 <= b.length) {
    const len = new DataView(b.buffer, b.byteOffset + i, 4).getUint32(0);
    const type = String.fromCharCode(b[i + 4]!, b[i + 5]!, b[i + 6]!, b[i + 7]!);
    if (i + 12 + len > b.length) return b;
    const chunk = b.subarray(i, i + 12 + len);
    const keyEnd = b.indexOf(0, i + 8);
    const key = keyEnd > i + 8 && keyEnd < i + 8 + len ? String.fromCharCode(...b.subarray(i + 8, keyEnd)) : '';
    const isOurs = (type === 'iTXt' && key === 'XML:com.adobe.xmp') || (type === 'tEXt' && (key === 'Title' || key === 'Description'));
    if (type === 'IDAT' && !placed) { parts.push(...ours); placed = true; }
    if (!isOurs) parts.push(chunk);
    i += 12 + len;
  }
  return placed ? concat(parts) : b;
}

// ---- WebP (RIFF): a VP8X header with the EXIF and XMP flags, and EXIF and XMP chunks at the end
const riffChunk = (fourcc: string, body: Uint8Array) => concat([ascii(fourcc), le32(body.length), body, body.length % 2 ? new Uint8Array(1) : new Uint8Array(0)]);
function webpSize(fourcc: string, d: Uint8Array): { w: number; h: number } | null {
  if (fourcc === 'VP8 ' && d.length >= 10 && d[3] === 0x9d && d[4] === 0x01 && d[5] === 0x2a) return { w: (d[6]! | (d[7]! << 8)) & 0x3fff, h: (d[8]! | (d[9]! << 8)) & 0x3fff };
  if (fourcc === 'VP8L' && d.length >= 5 && d[0] === 0x2f) { const v = d[1]! | (d[2]! << 8) | (d[3]! << 16) | (d[4]! << 24); return { w: (v & 0x3fff) + 1, h: ((v >>> 14) & 0x3fff) + 1 }; }
  return null;
}
function webpWith(b: Uint8Array, m: PhotoMeta): Uint8Array {
  if (!(startsWith(b, 0, 'RIFF') && startsWith(b, 8, 'WEBP'))) return b;
  const chunks: Array<{ id: string; data: Uint8Array }> = [];
  let i = 12;
  while (i + 8 <= b.length) {
    const id = String.fromCharCode(b[i]!, b[i + 1]!, b[i + 2]!, b[i + 3]!);
    const len = new DataView(b.buffer, b.byteOffset + i + 4, 4).getUint32(0, true);
    if (i + 8 + len > b.length) return b;
    chunks.push({ id, data: b.subarray(i + 8, i + 8 + len) });
    i += 8 + len + (len % 2);
  }
  const old = chunks.find((c) => c.id === 'EXIF')?.data, at = old && startsWith(old, 0, 'Exif\0\0') ? 6 : 0;
  const orientation = old ? exifOrientation(new DataView(old.buffer, old.byteOffset, old.byteLength), at, old.length) ?? 1 : 1;
  const keep = chunks.filter((c) => c.id !== 'EXIF' && c.id !== 'XMP ');
  let vp8x = keep.find((c) => c.id === 'VP8X')?.data;
  const rest = keep.filter((c) => c.id !== 'VP8X');
  let flags: number, w: number, h: number;
  if (vp8x && vp8x.length >= 10) {
    flags = vp8x[0]!; w = (vp8x[4]! | (vp8x[5]! << 8) | (vp8x[6]! << 16)) + 1; h = (vp8x[7]! | (vp8x[8]! << 8) | (vp8x[9]! << 16)) + 1;
  } else {
    const pic = rest.find((c) => c.id === 'VP8 ' || c.id === 'VP8L');
    const sz = pic ? webpSize(pic.id, pic.data) : null;
    if (!pic || !sz) return b;
    w = sz.w; h = sz.h; flags = rest.some((c) => c.id === 'ALPH') || (pic.id === 'VP8L' && ((pic.data[4]! >> 4) & 1) === 1) ? 0x10 : 0;
  }
  flags |= 0x08 | 0x04;
  vp8x = new Uint8Array([flags, 0, 0, 0, (w - 1) & 255, ((w - 1) >> 8) & 255, ((w - 1) >> 16) & 255, (h - 1) & 255, ((h - 1) >> 8) & 255, ((h - 1) >> 16) & 255]);
  const body = concat([riffChunk('VP8X', vp8x), ...rest.map((c) => riffChunk(c.id, c.data)), riffChunk('EXIF', exifBlock(m, orientation)), riffChunk('XMP ', xmpPacket(m))]);
  return concat([ascii('RIFF'), le32(body.length + 4), ascii('WEBP'), body]);
}

/** The file with its metadata inside; the same bytes back when the type is not an image this module knows or the file is broken. */
export function embedMeta(bytes: Uint8Array, contentType: string, m: PhotoMeta): Uint8Array {
  try {
    if (contentType === 'image/jpeg' && bytes[0] === 0xff && bytes[1] === 0xd8) return jpegWith(bytes, m);
    if (contentType === 'image/png' && bytes[0] === 0x89 && startsWith(bytes, 1, 'PNG')) return pngWith(bytes, m);
    if (contentType === 'image/webp') return webpWith(bytes, m);
  } catch { /* a file this module cannot read is stored as it is */ }
  return bytes;
}

/** True when the file already carries our XMP block (a cheap check for the backfill). */
export function hasMeta(bytes: Uint8Array): boolean {
  // JPEG and PNG carry the block near the start, WebP at the end
  const s = new TextDecoder('latin1').decode(bytes.subarray(0, 4096)) + new TextDecoder('latin1').decode(bytes.subarray(Math.max(0, bytes.length - 4096)));
  return s.includes('rdf:Description') && s.includes('xmpRights:Marked');
}
