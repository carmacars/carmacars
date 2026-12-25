import { imageSize } from '../drive-import/image-size.ts';

// REQ-1076 (Dec 12): a partner's photo was stored exactly as their CRM sent it (up to 8 MB) and drawn from that file on /cars:
// one 4.9 MB photo made PageSpeed's page weight 6.4 MB. A copied photo is now kept at most MAX_PX on its long side as WebP,
// the same rule the listing photos follow (server/photo-shrink.ts). Pure: sharp is passed in (a test box has none).
export const MAX_PX = 1600;
export const SHRINK_ABOVE_BYTES = 350_000;
export type SharpLike = (input: Uint8Array) => {
  rotate: () => ReturnType<SharpLike>;
  resize: (o: { width: number; height: number; fit: 'inside'; withoutEnlargement: true }) => ReturnType<SharpLike>;
  webp: (o: { quality: number; effort: number }) => ReturnType<SharpLike>;
  toBuffer: () => Promise<Uint8Array>;
};

/** The photo to store: the shrunk WebP when that is smaller, else the original. Never throws: a failed shrink keeps the photo. */
export async function shrinkPartnerPhoto(sharp: SharpLike | null, img: { bytes: Uint8Array; type: string }): Promise<{ bytes: Uint8Array; type: string }> {
  // REQ-1393: a photo the phone stored on its side is always made again upright, whatever its size
  const turned = (imageSize(img.bytes)?.orientation ?? 1) > 1;
  if (!sharp || (!turned && img.bytes.byteLength <= SHRINK_ABOVE_BYTES)) return img;
  try {
    const out = await sharp(img.bytes).rotate().resize({ width: MAX_PX, height: MAX_PX, fit: 'inside', withoutEnlargement: true }).webp({ quality: 80, effort: 4 }).toBuffer();
    return out.byteLength > 0 && (turned || out.byteLength < img.bytes.byteLength) ? { bytes: out, type: 'image/webp' } : img;
  } catch { return img; }
}

/** A photo already stored: the same format (the file keeps its address and type), upright, at most MAX_PX; the new size to record.
 *  When shrinking does not make it smaller the original stays and only its size is recorded, so the photo is not looked at again. */
export type SharpStored = (input: Uint8Array) => {
  rotate: () => ReturnType<SharpStored>;
  resize: (o: { width: number; height: number; fit: 'inside'; withoutEnlargement: true }) => ReturnType<SharpStored>;
  jpeg: (o: { quality: number; mozjpeg: boolean }) => ReturnType<SharpStored>;
  webp: (o: { quality: number; effort: number }) => ReturnType<SharpStored>;
  png: (o: { compressionLevel: number; palette: boolean }) => ReturnType<SharpStored>;
  metadata: () => Promise<{ width?: number; height?: number }>;
  toBuffer: (o: { resolveWithObject: true }) => Promise<{ data: Uint8Array; info: { width: number; height: number } }>;
};
export async function shrinkStoredPhoto(sharp: SharpStored, bytes: Uint8Array, type: string): Promise<{ bytes: Uint8Array; width: number; height: number; changed: boolean }> {
  const kept = async () => { const m = await sharp(bytes).metadata(); return { bytes, width: m.width ?? 1, height: m.height ?? 1, changed: false }; };
  try {
    let p = sharp(bytes).rotate().resize({ width: MAX_PX, height: MAX_PX, fit: 'inside', withoutEnlargement: true });
    p = type === 'image/png' ? p.png({ compressionLevel: 9, palette: true }) : type === 'image/webp' ? p.webp({ quality: 80, effort: 4 }) : p.jpeg({ quality: 82, mozjpeg: true });
    const { data, info } = await p.toBuffer({ resolveWithObject: true });
    return data.byteLength > 0 && data.byteLength < bytes.byteLength ? { bytes: data, width: info.width, height: info.height, changed: true } : await kept();
  } catch { return kept(); }
}
