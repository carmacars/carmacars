// REQ-706 (migration 5702): a partner's Shopify store as a source of cars and photos. Pure code: the server job
// (src/server/partner-sites.ts) fetches the JSON; this reads it, matches it to the cars on file and plans what to add.
// Relative imports with their extension: the unit tests run these files in Node directly.
import { parseName, toCents } from '../partner-crm/mapping.ts';

export interface ShopifyProduct { title?: string; handle?: string; variants?: Array<{ price?: string | number | null }>; images?: Array<{ src?: string }> }
export interface SiteCar { title: string; handle: string; make: string | null; model: string | null; trim: string | null; year: number | null; class: string; body: string | null;
  base_cents: number | null; photos: string[]; collections: string[] }
export interface FleetCar { id: string; sheet: string | null; name: string }

/** What a collection says about the class and body of its cars; the first match in this order wins. */
const BY_COLLECTION: Array<[string, { class: string; body: string | null }]> = [
  ['01-motors-exotics', { class: 'exotic', body: null }], ['suv', { class: 'suv', body: 'SUV' }], ['convertibles', { class: 'luxury', body: 'Convertible' }],
  ['coupe-2-door', { class: 'premium', body: 'Coupe' }], ['sedans', { class: 'premium', body: 'Sedan' }], ['economical-vehicles', { class: 'economy', body: null }],
  ['hotel-vehicles', { class: 'luxury', body: null }]];

export function classOf(collections: readonly string[]): { class: string; body: string | null } {
  for (const [h, v] of BY_COLLECTION) if (collections.includes(h)) return v;
  return { class: 'luxury', body: null };
}

/** The photo as a JPEG at a size we can use: their store keeps some originals as HEIC, which the bucket does not take. */
export function jpegUrl(src: string): string | null {
  try {
    const u = new URL(src);
    if (u.protocol !== 'https:') return null;
    u.searchParams.set('width', '1600');
    u.searchParams.set('format', 'jpg');
    return u.toString();
  } catch { return null; }
}

/** products from every rental collection, one entry a product with the collections it is in. */
export function siteCars(byCollection: ReadonlyArray<{ handle: string; products: ShopifyProduct[] }>): SiteCar[] {
  const seen = new Map<string, SiteCar>();
  for (const c of byCollection) {
    for (const p of c.products) {
      const title = String(p.title ?? '').replace(/\s+/g, ' ').trim();
      const handle = String(p.handle ?? '').trim();
      if (!title || !handle) continue;
      let car = seen.get(handle);
      if (!car) {
        const g = parseName(title);
        const photos = [...new Set((p.images ?? []).map((i) => (i.src ? jpegUrl(i.src) : null)).filter((x): x is string => !!x))];
        car = { title, handle, make: g.make, model: g.model, trim: g.trim, year: g.year, class: 'luxury', body: null, base_cents: toCents(p.variants?.[0]?.price), photos, collections: [] };
        seen.set(handle, car);
      }
      if (!car.collections.includes(c.handle)) car.collections.push(c.handle);
    }
  }
  return [...seen.values()]
    .map((c) => ({ ...c, ...classOf(c.collections) }));
}

/** A listing at a hotel rate ("Porsche Cayenne - Hotel") is the same physical car as its base listing: never a car of its own. */
const HOTEL = /\s*[-\u2013\u2014]\s*hotel(\s+rate)?\s*$/i;
export const isHotelListing = (title: string): boolean => HOTEL.test(title);
/** A colour in the title's brackets ("Mercedes C43 (White)") marks a separate car from its twin in another colour. */
const hasBracketColour = (title: string): boolean => /\((black|white|grey|gray|blue|red|silver|green|yellow|orange|brown|beige|gold)\)/i.test(title);

const COLOURS = new Set(['black', 'white', 'grey', 'gray', 'blue', 'red', 'silver', 'green', 'yellow', 'orange', 'brown', 'beige', 'gold']);
const DROP = new Set(['series', 'class', 'benz', 'rental', 'rentals', 'toronto', 'gta', 'luxury', 'the', 'and']);
const SAME: Record<string, string> = { comp: 'competition', conv: 'convertible', cabriolet: 'convertible', coupe: 'coupe' };
export function nameTokens(name: string): string[] {
  // letters and digits split ("GLE53" and "GLE 53", "X4M40" and "X4 M40i" name the same car)
  const t = String(name).toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/([a-z])(\d)/g, '$1 $2').replace(/(\d)([a-z])/g, '$1 $2').trim().split(' ').filter(Boolean).map((w) => SAME[w] ?? w);
  return [...new Set(t.filter((w) => !DROP.has(w) && !COLOURS.has(w)))];
}

export interface Plan { matches: Array<{ vehicle_id: string; urls: string[] }>; create: SiteCar[]; ambiguous: string[] }

const sameTitle = (sheet: string | null, title: string): boolean => (sheet ?? '').replace(/\s+/g, ' ').trim().toLowerCase() === title.toLowerCase();

/** Each site car goes to the one car on file whose words it contains or is contained in (the most alike wins). Two cars as alike as
 *  each other (the same model in two colours) get nothing, so a photo of a blue car never goes on the grey one. The one car on file under
 *  the site's exact title is that car, whatever else looks alike (REQ-737: "C43 AMG (Black)" tied with "C43 AMG"). No match: a new car. */
export function planSite(site: readonly SiteCar[], fleet: readonly FleetCar[], maxNew = 80): Plan {
  const ft = fleet.map((f) => ({ f, t: nameTokens(f.sheet ?? f.name) }));
  const matches: Plan['matches'] = [];
  const create: SiteCar[] = [];
  const ambiguous: string[] = [];
  const onFile = new Set(fleet.map((f) => (f.sheet ?? '').toLowerCase()));
  for (const c of site) {
    const hotel = isHotelListing(c.title);
    const st = nameTokens(hotel ? c.title.replace(HOTEL, '') : c.title);
    if (st.length === 0) continue;
    const named = fleet.filter((f) => sameTitle(f.sheet, c.title));
    if (named.length === 1 && named[0]) {
      if (c.photos.length) matches.push({ vehicle_id: named[0].id, urls: c.photos });
      continue;
    }
    const scored = ft.map(({ f, t }) => {
      const inter = t.filter((w) => st.includes(w)).length;
      const contained = t.length > 0 && (inter === t.length || inter === st.length);
      return { f, score: contained ? inter / (t.length + st.length - inter) : 0 };
    }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
    const best = scored[0];
    if (!best) {
      if (!hotel && create.length < maxNew && c.base_cents && !onFile.has(c.title.toLowerCase())) create.push(c);
      continue;
    }
    if (scored[1] && scored[1].score === best.score) {
      if (hotel) continue;
      // the same model in another colour is its own car (the owner, Dec 4); only an unmarked tie is left for a person
      if (hasBracketColour(c.title) && create.length < maxNew && c.base_cents && !onFile.has(c.title.toLowerCase())) create.push(c);
      else ambiguous.push(c.title);
      continue;
    }
    if (c.photos.length) matches.push({ vehicle_id: best.f.id, urls: c.photos });
  }
  return { matches, create, ambiguous };
}

/** The row app.partner_fleet_import_0093 takes for a car we add from the site. Its year is the latest plausible one unless the title has it
 *  (the database flags it approximate); the 3+ day and 7+ day rates equal the daily rate (the site shows one price). */
/** The colour a title names ("Range Rover Velar (White)"), capitalised; null when it names none. */
export function colourOf(title: string): string | null {
  const m = title.toLowerCase().match(/\b(black|white|grey|gray|blue|red|silver|green|yellow|orange|brown|beige|gold)\b/);
  return m ? (m[1] ?? '').replace('gray', 'grey').replace(/^./, (x) => x.toUpperCase()) : null;
}

export function importRow(c: SiteCar, fallbackYear = 2025) {
  const base = c.base_cents ?? 0;
  const parts = c.title.split(' ');
  return { sheet: c.title, make: c.make ?? parts[0] ?? c.title, model: c.model ?? parts[1] ?? c.title, trim: c.trim, colour: colourOf(c.title), body: c.body, seats: null, doors: null,
    drive: null, transmission: null, class: c.class, year: c.year ?? fallbackYear, included: false, base, multi: base, long: base };
}
