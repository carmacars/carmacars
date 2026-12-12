// REQ-1078: the one search and filter every staff car list and car picker uses (web and app). Pure, so it is tested alone.
export type CarFacts = { id: string; make: string; model: string; year: number | null; trim: string | null; plate: string | null; code: string | null; fleet: string | null;
  group: 'company' | 'partner' | 'owner'; whose_id: string; whose: string };
export type PickCar = { id: string; label: string };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const flat = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** What a search matches: make, model, year, trim, plate, car code, fleet number, the label shown, and who owns it. */
export function haystack(c: PickCar, f?: CarFacts): { words: string; flat: string } {
  const words = norm([c.label, f?.make, f?.model, f?.year ?? '', f?.trim, f?.plate, f?.code, f?.fleet, f?.whose].filter(Boolean).join(' '));
  return { words, flat: flat(words) };
}

/** Every word typed must be found (so "civic 2019" and "cc 7f3a" both work); a code or plate typed with or without a dash or space also matches. */
export function matches(c: PickCar, f: CarFacts | undefined, q: string): boolean {
  const t = norm(q);
  if (!t) return true;
  const h = haystack(c, f);
  return t.split(' ').every((w) => h.words.includes(w)) || h.flat.includes(flat(q));
}

/** The "whose" choices: all, company cars, then each partner and each owner that has a car in the list. */
export function whoseChoices(cars: readonly PickCar[], index: ReadonlyMap<string, CarFacts>): Array<{ key: string; label: string }> {
  const seen = new Map<string, { label: string; group: CarFacts['group'] }>();
  for (const c of cars) { const f = index.get(c.id); if (f && !seen.has(f.whose_id) && f.group !== 'company') seen.set(f.whose_id, { label: f.whose, group: f.group }); }
  const part = [...seen].filter(([, v]) => v.group === 'partner').sort((a, b) => a[1].label.localeCompare(b[1].label));
  const own = [...seen].filter(([, v]) => v.group === 'owner').sort((a, b) => a[1].label.localeCompare(b[1].label));
  const company = cars.some((c) => index.get(c.id)?.group === 'company');
  return [{ key: '', label: 'All cars' }, ...(company ? [{ key: 'company', label: 'Company cars' }] : []),
    ...part.map(([k, v]) => ({ key: k, label: `Partner: ${v.label}` })), ...own.map(([k, v]) => ({ key: k, label: `Owner: ${v.label}` }))];
}

export function inWhose(f: CarFacts | undefined, key: string): boolean {
  if (!key) return true;
  if (!f) return false;
  return key === 'company' ? f.group === 'company' : f.whose_id === key;
}

/** The list after the search and the whose filter. The chosen car stays in it so the field never loses its value. */
export function filterCars<T extends PickCar>(cars: readonly T[], index: ReadonlyMap<string, CarFacts>, q: string, whose: string, keep?: string): T[] {
  return cars.filter((c) => c.id === keep || (inWhose(index.get(c.id), whose) && matches(c, index.get(c.id), q)));
}
