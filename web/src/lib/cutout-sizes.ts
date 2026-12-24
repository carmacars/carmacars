// REQ-939 (Dec 12): the home and owner heroes drew each car cutout from its full PNG (650 to 830 KiB, up to 1600 px wide)
// on a phone where the car is about 300 px wide: PageSpeed counted 2.8 MB to save on the home page and LCP 10.8 s on
// /list-your-car. A cutout is now served as WebP at the width the screen needs (app/cutout/[w]/[...path]/route.ts, with
// sharp on our server). Pure (features/listing/cutout-edit.test.ts).
import { photoName } from './photo-fit.ts';

export const CUTOUT_WIDTHS = [480, 960, 1440] as const;
const KEY = /^site\/cutouts\/[0-9a-f-]{36}\/[a-z_]+(?:-cut)?-[0-9a-f]{6,40}(?:\.matte)?\.(?:png|webp)$/;

/** Only a cutout of the public bucket, never another file: the route reads storage by this key. */
export const isCutoutKey = (key: string) => KEY.test(key) && !key.includes('..');
export const isCutoutWidth = (w: number) => (CUTOUT_WIDTHS as readonly number[]).includes(w);

type Cut = { path: string; width: number; alt?: string | null };
const at = (c: Cut, w: number) => `/cutout/${w}/${c.path}/${photoName(c.alt)}.webp`;
/** The route's key: the cutout's path, without the name of the car the address ends with (REQ-1333; older addresses have none). */
export const cutoutKey = (seg: string[]) => (/\.webp$/.test(seg.at(-1) ?? '') && /\.(?:png|webp)$/.test(seg.at(-2) ?? '') ? seg.slice(0, -1) : seg).join('/');
/** The src of one cutout: its largest WebP, named by the car (REQ-1333: the full PNG weighed up to 907 KB); any other file as it is. */
export const cutoutSrc = (c: Cut, url: (path: string) => string) => (isCutoutKey(c.path) && c.width > 0 ? at(c, CUTOUT_WIDTHS.at(-1)!) : url(c.path));
/** The srcset of one cutout: the WebP sizes; undefined when the file is no wider than the smallest. */
export function cutoutSrcSet(c: Cut): string | undefined {
  if (!isCutoutKey(c.path) || !(c.width > CUTOUT_WIDTHS[0])) return undefined;
  const over = CUTOUT_WIDTHS.findIndex((w) => w >= c.width);
  return CUTOUT_WIDTHS.slice(0, over < 0 ? undefined : over + 1).map((w) => `${at(c, w)} ${Math.min(w, c.width)}w`).join(', ');
}

/** How wide the car is drawn: its box's share of the section (percent) times the section's own `sizes`, per media query. */
export function cutoutSizes(sizes: string, widePct: number, tallPct: number): string {
  const parts = sizes.split(',').map((s) => s.trim()).filter(Boolean);
  const scale = (vw: string, pct: number) => vw.replace(/(\d+(?:\.\d+)?)vw/, (_, n: string) => `${Math.max(1, Math.ceil((Number(n) * pct) / 100))}vw`);
  return parts.map((p) => (/^\(/.test(p) ? p.replace(/\)\s+(.+)$/, (_, v: string) => `) ${scale(v, widePct)}`) : scale(p, tallPct))).join(', ');
}
