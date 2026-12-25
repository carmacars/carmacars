// REQ-1059 (Dec 13, iPhone Safari "A problem repeatedly occurred" on /cars): a photo with no smaller copies (every partner
// photo: 411, 129 of them the 24-megapixel originals their CRM sent, 4284 x 5712) was drawn at full size in each card and
// again in its drive-off layers. One such photo decodes to about 98 MB; scrolling /cars as an iPhone held 2.5 GB and iOS
// ended the tab. Such a photo is drawn from a copy made on the server at a card's width.
// REQ-1333 (Dec 24): those copies lived under /api/, which robots.txt closes, so image search could read only the full JPEG
// (up to 560 KB, a partner's under a hash for a name). They are now at /photos/<width>/<photo>/<what it shows>.webp: open to
// crawlers, WebP under 200 KB, named by the photo's alt text; src, srcset, the structured data and the sitemap give the same
// address. /api/photo-fit still answers for pages kept before this. Pure.
export const FIT_WIDTHS = [480, 800, 1200, 1800] as const;
export type FitWidth = (typeof FIT_WIDTHS)[number];
/** The most bytes a public photo may weigh (the route lowers the quality until it fits). */
export const PHOTO_MAX_BYTES = 200_000;
const PATH = /^(?!\/)(?!.*\.\.)[A-Za-z0-9_\-./]+\.(?:jpe?g|png|webp)$/i;
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The file name of a photo, from what it shows: "2015 Cadillac CTS, left side view, for rent in Toronto" is 2015-cadillac-cts-left-side-view. */
export function photoName(alt: string | null | undefined): string {
  const s = (alt ?? '').replace(/,? for rent in .*$/i, '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return s.length > 80 ? s.slice(0, 80).replace(/-[^-]*$/, '') : s || 'rental-car';
}
/** The address of a photo's copy at width w. Null for a path that is not a stored photo. */
export function fitPath(path: string, w: FitWidth, alt?: string | null): string | null {
  return PATH.test(path) ? `/photos/${w}/${path}/${photoName(alt)}.webp` : null;
}
/** The largest copy a page offers: at its own width, at most 1800; 1200 when its width is not known (partner originals). */
const top = (width: number | null | undefined): FitWidth => (width ? FIT_WIDTHS.find((x) => x >= width) ?? 1800 : 1200);
/** The one address of a photo for src, the structured data and the sitemap. Null: not a stored photo (a drawing of the site, an outside file). */
export const fitSrc = (p: { path: string; width?: number | null; alt?: string | null }): string | null => fitPath(p.path, top(p.width), p.alt);
/** The srcset of a stored photo that has no smaller copies of its own: the server's copies, at most 1200 wide (REQ-1059). */
export function fitSrcSet(path: string, alt?: string | null): string | undefined {
  if (!PATH.test(path)) return undefined;
  return FIT_WIDTHS.filter((w) => w <= 1200).map((w) => `${fitPath(path, w, alt)} ${w}w`).join(', ');
}
/** REQ-318 (Dec 23): the srcset of one of our own photos, every size as WebP, up to its own width (at most 1800). Undefined: not a
 *  stored photo, or one with no width on file. */
export function ownSrcSet(p: { path: string; width?: number | null; alt?: string | null }): string | undefined {
  const w = p.width ?? 0;
  if (!PATH.test(p.path) || w <= FIT_WIDTHS[0]) return undefined;
  return [...FIT_WIDTHS.filter((x) => x < w).map((x) => `${fitPath(p.path, x, p.alt)} ${x}w`), ...(w <= 1800 ? [`${fitSrc(p)} ${w}w`] : [])].join(', ');
}
/** The srcset a page gives a stored photo; own: the list of its stored copies, if any. REQ-1333 (Dec 25): a photo with stored
 *  copies but no width on file also gets the server's copies (four cars offered their stored 1200 file, one of 224 KB). */
export const pageSrcSet = (p: { path: string; width?: number | null; alt?: string | null }, own: string | undefined): string | undefined =>
  own && p.width ? ownSrcSet(p) ?? own : fitSrcSet(p.path, p.alt) ?? own;
/** The route's reading of its address: the width and the stored photo's path, or null (any other address is a 404). */
export function parsePhoto(w: string, seg: string[]): { w: FitWidth; path: string } | null {
  const file = seg.at(-1) ?? '';
  if (!file.endsWith('.webp') || file.length > 90 || !NAME.test(file.slice(0, -'.webp'.length))) return null;
  return fitOf(w, seg.slice(0, -1).join('/'));
}
/** The same for the older /api/photo-fit addresses: the photo's own path, then .webp. */
export function parseFit(w: string, seg: string[]): { w: FitWidth; path: string } | null {
  const joined = seg.join('/');
  return joined.endsWith('.webp') ? fitOf(w, joined.slice(0, -'.webp'.length)) : null;
}
function fitOf(w: string, path: string): { w: FitWidth; path: string } | null {
  const n = Number(w) as FitWidth;
  return FIT_WIDTHS.includes(n) && PATH.test(path) ? { w: n, path } : null;
}
