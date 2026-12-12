// REQ-595 and queue section 244 (Dec 4: "every single photo ... incredibly detailed metadata, automatically"). Audit of the
// live site that day: every car photo had an alt text ("2015 Cadillac CTS Luxury, left side view") but it named no place and
// no brand, and the car pages carried no ImageObject. Computed when the page renders, so every old and new photo gets it with
// no backfill and no manual step. Pure, no imports (the unit test runs it in Node).

/** The alt text with the place and the brand: "2015 Cadillac CTS Luxury, left side view, for rent in Toronto from CarmaCars". */
export function photoAlt(alt: string | null | undefined, city: string, brand: string): string {
  const a = (alt ?? '').trim().replace(/[.\s]+$/, '');
  if (!a) return a;
  if (a.toLowerCase().includes(city.toLowerCase()) || a.toLowerCase().includes(brand.toLowerCase())) return a;
  return `${a}, for rent in ${city} from ${brand}`;
}

export interface LdPhoto { path: string; alt: string; width?: number; height?: number; real?: boolean; sample?: boolean; generated?: boolean; placeholder?: boolean }

/** One ImageObject per real photo of the car (at most 12): what it shows, who owns it, where, and the first as the page's picture. */
export function photoObjects(photos: LdPhoto[], o: { abs: (p: string) => string; pageUrl: string; title: string; city: string; brand: string; businessId: string; year: number }): Array<Record<string, unknown>> {
  return photos.filter((p) => p.real && !p.sample && !p.placeholder && p.path && p.alt).slice(0, 12).map((p, i) => ({
    '@type': 'ImageObject', '@id': `${o.pageUrl}#photo-${i + 1}`, contentUrl: o.abs(p.path), url: o.abs(p.path), name: `${o.title}: ${p.alt.replace(/,? for rent in .*$/, '')}`,
    caption: photoAlt(p.alt, o.city, o.brand), description: `${o.title}, a rental car in ${o.city} from ${o.brand}.`, encodingFormat: /\.webp(\?|$)/i.test(p.path) ? 'image/webp' : 'image/jpeg',
    ...(p.width ? { width: p.width } : {}), ...(p.height ? { height: p.height } : {}), representativeOfPage: i === 0,
    creator: { '@id': o.businessId }, creditText: o.brand, copyrightNotice: `${o.year} ${o.brand}`, acquireLicensePage: o.pageUrl, contentLocation: { '@type': 'City', name: o.city }
  }));
}
