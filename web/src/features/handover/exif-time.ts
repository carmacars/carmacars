// 6415: when a photo was taken, for the bulk upload. The JPEG's EXIF DateTimeOriginal (the camera's clock, Toronto time as typed
// on the phone), else the file's own date. Pure: no imports. Returns an ISO instant, or null when neither is usable.

/** The EXIF "YYYY:MM:DD HH:MM:SS" text of a JPEG (first 256 KB read), or null. */
export function exifDateText(bytes: Uint8Array): string | null {
  if (bytes.length < 12 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let o = 2;
  while (o + 4 < bytes.length) {
    if (bytes[o] !== 0xff) return null;
    const marker = bytes[o + 1]!;
    const len = (bytes[o + 2]! << 8) | bytes[o + 3]!;
    if (marker === 0xe1 && bytes[o + 4] === 0x45 && bytes[o + 5] === 0x78 && bytes[o + 6] === 0x69 && bytes[o + 7] === 0x66) return fromTiff(bytes, o + 10);
    if (marker === 0xda || len < 2) return null;
    o += 2 + len;
  }
  return null;
}

function fromTiff(b: Uint8Array, t: number): string | null {
  if (t + 8 > b.length) return null;
  const little = b[t] === 0x49;
  const u16 = (p: number) => (little ? b[p]! | (b[p + 1]! << 8) : (b[p]! << 8) | b[p + 1]!);
  const u32 = (p: number) => (little ? (b[p]! | (b[p + 1]! << 8) | (b[p + 2]! << 16) | (b[p + 3]! << 24)) >>> 0 : ((b[p]! << 24) | (b[p + 1]! << 16) | (b[p + 2]! << 8) | b[p + 3]!) >>> 0);
  const ifd = (start: number, want: number[]): Map<number, number> => {
    const out = new Map<number, number>();
    if (start + 2 > b.length) return out;
    const n = u16(start);
    for (let i = 0; i < n && start + 2 + i * 12 + 12 <= b.length; i++) {
      const e = start + 2 + i * 12;
      const tag = u16(e);
      if (want.includes(tag)) out.set(tag, tag === 0x8769 ? u32(e + 8) : u32(e + 8));
    }
    return out;
  };
  const root = ifd(t + u32(t + 4), [0x8769]);
  const exif = root.get(0x8769);
  if (exif === undefined) return null;
  const tags = ifd(t + exif, [0x9003, 0x9004]);
  const at = tags.get(0x9003) ?? tags.get(0x9004);
  if (at === undefined || t + at + 19 > b.length) return null;
  let s = '';
  for (let i = 0; i < 19; i++) s += String.fromCharCode(b[t + at + i]!);
  return /^\d{4}:\d{2}:\d{2} \d{2}:\d{2}:\d{2}$/.test(s) ? s : null;
}

/** "2026:12:09 14:05:33" as the "2026-12-09T14:05" Toronto input text. */
export const exifToInput = (s: string): string => `${s.slice(0, 4)}-${s.slice(5, 7)}-${s.slice(8, 10)}T${s.slice(11, 16)}`;
