// REQ-1059 (Dec 13, iPhone Safari "A problem repeatedly occurred" on /cars): a photo with no smaller copies (every partner
// photo: 411, 129 of them the 24-megapixel originals their CRM sent, 4284 x 5712) was drawn at full size in each card and
// again in its drive-off layers. One such photo decodes to about 98 MB; scrolling /cars as an iPhone held 2.5 GB and iOS
// ended the tab. Such a photo is now drawn from a copy made on the server at a card's width (/api/photo-fit). Pure.
export const FIT_WIDTHS = [480, 800, 1200] as const;
export type FitWidth = (typeof FIT_WIDTHS)[number];
const PATH = /^(?!\/)(?!.*\.\.)[A-Za-z0-9_\-./]+\.(?:jpe?g|png|webp)$/i;

/** The address of a photo's copy at width w (the photo's own path, then .webp). Null for a path that is not a stored photo. */
export function fitPath(path: string, w: FitWidth): string | null {
  return PATH.test(path) ? `/api/photo-fit/${w}/${path}.webp` : null;
}
/** The srcset of a stored photo that has no smaller copies of its own: the server's copies at the card widths. */
export function fitSrcSet(path: string): string | undefined {
  if (!PATH.test(path)) return undefined;
  return FIT_WIDTHS.map((w) => `${fitPath(path, w)} ${w}w`).join(', ');
}
/** REQ-318 (Dec 23): the srcset of one of our own photos. Its card sizes come as WebP from the same route (21 KB where the stored JPEG
 *  is 64 KB: the first photo of /cars came after Google's 2.5 s), its full file stays the largest choice. Undefined: not a stored photo,
 *  or one with no width on file. */
export function ownSrcSet(p: { path: string; width?: number | null }, url: (path: string) => string): string | undefined {
  const w = p.width ?? 0;
  if (!PATH.test(p.path) || w <= FIT_WIDTHS[0]) return undefined;
  return [...FIT_WIDTHS.filter((x) => x < w).map((x) => `${fitPath(p.path, x)} ${x}w`), `${url(p.path)} ${w}w`].join(', ');
}
/** The route's reading of its address: the width and the stored photo's path, or null (any other address is a 404). */
export function parseFit(w: string, seg: string[]): { w: FitWidth; path: string } | null {
  const n = Number(w) as FitWidth;
  if (!FIT_WIDTHS.includes(n)) return null;
  const joined = seg.join('/');
  if (!joined.endsWith('.webp')) return null;
  const path = joined.slice(0, -'.webp'.length);
  return PATH.test(path) ? { w: n, path } : null;
}
