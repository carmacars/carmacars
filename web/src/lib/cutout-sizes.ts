// REQ-939 (Dec 12): the home and owner heroes drew each car cutout from its full PNG (650 to 830 KiB, up to 1600 px wide)
// on a phone where the car is about 300 px wide: PageSpeed counted 2.8 MB to save on the home page and LCP 10.8 s on
// /list-your-car. A cutout is now served as WebP at the width the screen needs (app/cutout/[w]/[...path]/route.ts, with
// sharp on our server); the full file stays the largest choice. Pure (features/listing/cutout-edit.test.ts).
export const CUTOUT_WIDTHS = [480, 960] as const;
const KEY = /^site\/cutouts\/[0-9a-f-]{36}\/[a-z_]+(?:-cut)?-[0-9a-f]{6,40}(?:\.matte)?\.(?:png|webp)$/;

/** Only a cutout of the public bucket, never another file: the route reads storage by this key. */
export const isCutoutKey = (key: string) => KEY.test(key) && !key.includes('..');
export const isCutoutWidth = (w: number) => (CUTOUT_WIDTHS as readonly number[]).includes(w);

/** The srcset of one cutout: the WebP sizes narrower than the file, then the file itself at its own width. */
export function cutoutSrcSet(c: { path: string; width: number }, url: (path: string) => string): string | undefined {
  if (!isCutoutKey(c.path) || !(c.width > 0)) return undefined;
  const small = CUTOUT_WIDTHS.filter((w) => w < c.width).map((w) => `/cutout/${w}/${c.path} ${w}w`);
  return small.length ? [...small, `${url(c.path)} ${c.width}w`].join(', ') : undefined;
}

/** How wide the car is drawn: its box's share of the section (percent) times the section's own `sizes`, per media query. */
export function cutoutSizes(sizes: string, widePct: number, tallPct: number): string {
  const parts = sizes.split(',').map((s) => s.trim()).filter(Boolean);
  const scale = (vw: string, pct: number) => vw.replace(/(\d+(?:\.\d+)?)vw/, (_, n: string) => `${Math.max(1, Math.ceil((Number(n) * pct) / 100))}vw`);
  return parts.map((p) => (/^\(/.test(p) ? p.replace(/\)\s+(.+)$/, (_, v: string) => `) ${scale(v, widePct)}`) : scale(p, tallPct))).join(', ');
}
