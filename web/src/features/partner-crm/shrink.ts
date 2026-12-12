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
  if (!sharp || img.bytes.byteLength <= SHRINK_ABOVE_BYTES) return img;
  try {
    const out = await sharp(img.bytes).rotate().resize({ width: MAX_PX, height: MAX_PX, fit: 'inside', withoutEnlargement: true }).webp({ quality: 80, effort: 4 }).toBuffer();
    return out.byteLength > 0 && out.byteLength < img.bytes.byteLength ? { bytes: out, type: 'image/webp' } : img;
  } catch { return img; }
}
