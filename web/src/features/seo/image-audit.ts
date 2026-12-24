// REQ-1333: the rules a public picture keeps (queue doc section 244): an alt attribute, WebP (or a drawing) under 200 KB, a file
// name that says what it shows, and an address crawlers may read. Pure; web/tests/lint/image-seo.mjs runs it on the live site.
import { PHOTO_MAX_BYTES } from '../../lib/photo-fit.ts';

export interface PageImage { url: string; alt: string | null }
const attr = (tag: string, name: string) => { const m = new RegExp(`\\s${name}=(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag); return m ? (m[1] ?? m[2] ?? '').replace(/&amp;/g, '&') : null; };

/** Every picture of a page: the src and the largest srcset choice of each img, with its alt text (null: no alt attribute). */
export function imagesOf(html: string): PageImage[] {
  return (html.match(/<img\b[^>]*>/gi) ?? []).flatMap((tag) => {
    const last = attr(tag, 'srcset')?.split(',').at(-1)?.trim().split(/\s+/)[0];
    return [...new Set([attr(tag, 'src'), last].filter((u): u is string => !!u && !u.startsWith('data:')))].map((url) => ({ url, alt: attr(tag, 'alt') }));
  });
}
/** What is wrong with a page's img tags: no alt attribute, or a car photo that has alt text nowhere on the page. */
export function altProblems(imgs: PageImage[]): string[] {
  const told = new Set(imgs.filter((i) => i.alt).map((i) => i.url));
  return [...new Set(imgs.filter((i) => i.alt === null || (!i.alt && /\/photos\/\d+\/(?!site\/)/.test(i.url) && !told.has(i.url))).map((i) => `${i.url}: no alt text`))];
}
/** What is wrong with one picture file. */
export function fileProblem(url: string, r: { status: number; type: string; bytes: number }): string | null {
  const path = new URL(url, 'https://x').pathname, name = decodeURIComponent(path.split('/').at(-1) ?? '');
  if (r.status !== 200) return `answers ${r.status}`;
  if (path.startsWith('/api/')) return 'its address is closed to crawlers (/api/)';
  if (r.bytes > PHOTO_MAX_BYTES) return `${Math.round(r.bytes / 1000)} KB, over ${PHOTO_MAX_BYTES / 1000}`;
  if (r.type !== 'image/svg+xml' && (/\/vehicle-public\/(vehicles|partners|stock)\//.test(path) || (/^\/(photos|cutout)\//.test(path) && r.type !== 'image/webp'))) return `${r.type || 'unknown type'}, not our WebP`;
  if (/^(img|dsc|dscn|pxl|image)[_-]?\d+/i.test(name) || /^[0-9a-f-]{12,}\.\w+$/i.test(name)) return 'its file name says nothing';
  return null;
}
