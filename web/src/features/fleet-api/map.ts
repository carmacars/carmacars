// The public fleet list (REQ-1193): what boook.ca and ajar.rent may show of our cars. A read of what the website already
// publishes (the fleet read, never a plate, VIN, owner or fleet number), shaped as a small stable JSON. No imports.
export interface FleetIn {
  slug: string; path: string; canonical_path: string; year: number | null; make: string; model: string; trim: string | null;
  colour: string | null; class: string; body_style: string | null; seats: number | null; transmission: string | null; fuel: string;
  home_area: string | null; car_code?: string | null; is_sample?: boolean; taking_requests: boolean; daily_rate_cents: number;
  weekly_rate_cents: number; monthly_rate_cents: number; km_allowance_per_day: number; deposit_cents: number; cover: { path: string; alt: string } | null;
  updated_at: string | null;
}
export interface FleetOut {
  id: string; name: string; year: number | null; make: string; model: string; trim: string | null; colour: string | null; class: string;
  body_style: string | null; seats: number | null; transmission: string | null; fuel: string; area: string | null;
  daily_cad: number; weekly_cad: number | null; monthly_cad: number | null; km_per_day: number; deposit_cad: number;
  photo: string | null; photo_alt: string | null; url: string; book_url: string; updated_at: string | null;
}
const dollars = (c: number) => Math.round(c) / 100;
const orNull = (c: number) => (c > 0 ? dollars(c) : null);
/** `ref` is the asking site (boook, ajar): it rides on the car's address so a booking is credited to it. */
export function fleetOut(cars: FleetIn[], site: string, photoUrl: (p: string) => string, ref: string | null): FleetOut[] {
  const tag = (u: string) => (ref ? `${u}${u.includes('?') ? '&' : '?'}ref=${encodeURIComponent(ref)}` : u);
  return cars.filter((c) => !c.is_sample && c.taking_requests && c.daily_rate_cents > 0).map((c) => {
    const url = `${site}${c.canonical_path || c.path}`;
    return {
      id: c.car_code || c.slug, name: [c.year, c.make, c.model].filter(Boolean).join(' '), year: c.year, make: c.make, model: c.model,
      trim: c.trim, colour: c.colour, class: c.class, body_style: c.body_style, seats: c.seats, transmission: c.transmission, fuel: c.fuel,
      area: c.home_area, daily_cad: dollars(c.daily_rate_cents), weekly_cad: orNull(c.weekly_rate_cents), monthly_cad: orNull(c.monthly_rate_cents),
      km_per_day: c.km_allowance_per_day, deposit_cad: dollars(c.deposit_cents), photo: c.cover ? photoUrl(c.cover.path) : null,
      photo_alt: c.cover?.alt ?? null, url: tag(url), book_url: tag(url), updated_at: c.updated_at
    };
  });
}
/** Only the sites that list our cars may ask for a ref tag; anything else is ignored. */
export const REFS: ReadonlySet<string> = new Set(['boook', 'ajar']);
export const refOf = (v: string | null) => (v && REFS.has(v) ? v : null);
