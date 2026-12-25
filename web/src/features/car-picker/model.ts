// REQ-1078: the one search and filter every staff car list and car picker uses (web and app). Pure, so it is tested alone.
export type CarFacts = { id: string; make: string; model: string; year: number | null; trim: string | null; plate: string | null; code: string | null; fleet: string | null;
  group: 'company' | 'partner' | 'owner'; whose_id: string; whose: string; /** REQ-1356: the labels of its classes (Economy, SUV ...) */ classes?: string[] };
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

const GROUP_WORDS: Record<string, string> = { ours: 'Ours (not a partner\'s)', company: 'Company cars', owners: 'Owners\' cars', partners: 'All partner cars' };

/** The "whose" choices: all, company cars, then each partner and each owner that has a car in the list. */
export function whoseChoices(cars: readonly PickCar[], index: ReadonlyMap<string, CarFacts>): Array<{ key: string; label: string }> {
  const seen = new Map<string, { label: string; group: CarFacts['group'] }>();
  for (const c of cars) { const f = index.get(c.id); if (f && !seen.has(f.whose_id) && f.group !== 'company') seen.set(f.whose_id, { label: f.whose, group: f.group }); }
  const part = [...seen].filter(([, v]) => v.group === 'partner').sort((a, b) => a[1].label.localeCompare(b[1].label));
  const own = [...seen].filter(([, v]) => v.group === 'owner').sort((a, b) => a[1].label.localeCompare(b[1].label));
  const groups = new Set(cars.map((c) => index.get(c.id)?.group));
  // REQ-1356: "if it belongs to a partner company, if it's ours": ours is every car that is not a partner's (company cars and owners' cars)
  return [{ key: '', label: 'All cars' }, ...(part.length && (groups.has('company') || own.length) ? [{ key: 'ours', label: GROUP_WORDS.ours! }] : []),
    ...(groups.has('company') ? [{ key: 'company', label: GROUP_WORDS.company! }] : []), ...(own.length > 1 ? [{ key: 'owners', label: GROUP_WORDS.owners! }] : []),
    ...(part.length > 1 ? [{ key: 'partners', label: GROUP_WORDS.partners! }] : []),
    ...part.map(([k, v]) => ({ key: k, label: `Partner: ${v.label}` })), ...own.map(([k, v]) => ({ key: k, label: `Owner: ${v.label}` }))];
}

export function inWhose(f: CarFacts | undefined, key: string): boolean {
  if (!key) return true;
  if (!f) return false;
  if (key === 'ours') return f.group !== 'partner';
  const group = { company: 'company', owners: 'owner', partners: 'partner' }[key];
  return group ? f.group === group : f.whose_id === key;
}

/** The list after the search and the filter. The chosen car stays in it so the field never loses its value. */
export function filterCars<T extends PickCar>(cars: readonly T[], index: ReadonlyMap<string, CarFacts>, q: string, choice: CarChoice, keep?: string): T[] {
  return cars.filter((c) => c.id === keep || (carPasses(index.get(c.id), choice) && matches(c, index.get(c.id), q)));
}

// REQ-1356: the one car filter of every staff list and picker: whose car, make, model, class. The choice is in the address
// (car_whose, car_make, car_model, car_class), so a link keeps it and every car list of the page follows it.
export type CarChoice = { whose: string; make: string; model: string; cls: string };
export const NO_CAR_CHOICE: CarChoice = { whose: '', make: '', model: '', cls: '' };
export const CAR_PARAMS = { whose: 'car_whose', make: 'car_make', model: 'car_model', cls: 'car_class' } as const;
export const CAR_PARAM_NAMES: readonly string[] = Object.values(CAR_PARAMS);
export const carChosen = (c: CarChoice): boolean => !!(c.whose || c.make || c.model || c.cls);
export function readCarChoice(get: (name: string) => string | null | undefined): CarChoice {
  const v = (n: string) => (get(n) ?? '').trim().slice(0, 80);
  return { whose: v(CAR_PARAMS.whose), make: v(CAR_PARAMS.make), model: v(CAR_PARAMS.model), cls: v(CAR_PARAMS.cls) };
}
/** The choice after one field changes: another make drops the model, which belongs to the old make. */
export const withCarChoice = (c: CarChoice, k: keyof CarChoice, v: string): CarChoice => ({ ...c, ...(k === 'make' ? { model: '' } : {}), [k]: v });

export function carPasses(f: CarFacts | undefined, c: CarChoice): boolean {
  if (!carChosen(c)) return true;
  return !!f && inWhose(f, c.whose) && (!c.make || f.make === c.make) && (!c.model || f.model === c.model) && (!c.cls || (f.classes ?? []).includes(c.cls));
}

export type CarOption = { key: string; label: string };
export type CarFacets = Record<keyof CarChoice, CarOption[]>;
/** What each field offers for these cars, with how many rows it leaves given the other fields. Only "all" means nothing to choose. */
export function carFacets(facts: ReadonlyArray<CarFacts | undefined>, c: CarChoice): CarFacets {
  const known = facts.filter((f): f is CarFacts => !!f);
  const left = (k: keyof CarChoice) => known.filter((f) => carPasses(f, k === 'make' ? { ...c, make: '', model: '' } : { ...c, [k]: '' }));
  const count = (k: keyof CarChoice, keys: (f: CarFacts) => string[], label: (key: string, f: CarFacts) => string): CarOption[] => {
    const m = new Map<string, { label: string; n: number }>();
    for (const f of left(k)) for (const key of keys(f)) { const x = m.get(key); if (x) x.n += 1; else m.set(key, { label: label(key, f), n: 1 }); }
    if (c[k] && !m.has(c[k])) m.set(c[k], { label: c[k], n: 0 });
    return [...m].map(([key, x]) => ({ key, label: `${x.label} (${x.n})` })).sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true }));
  };
  const inGroup = left('whose');
  const whose = whoseChoices(known.map((f) => ({ id: f.id, label: '' })), new Map(known.map((f) => [f.id, f] as const))).slice(1)
    .map((o) => ({ key: o.key, label: `${o.label} (${inGroup.filter((f) => inWhose(f, o.key)).length})` }));
  // the choice in force stays in its field, also over a list that has none of those cars
  if (c.whose && !whose.some((o) => o.key === c.whose)) whose.push({ key: c.whose, label: `${GROUP_WORDS[c.whose] ?? 'The chosen owner or partner'} (0)` });
  return { whose: whose.length > 1 || c.whose ? whose : [], make: count('make', (f) => [f.make], (k) => k),
    model: count('model', (f) => [f.model], (k, f) => (c.make ? k : `${f.make} ${k}`)), cls: count('cls', (f) => f.classes ?? [], (k) => k) };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NUMBER = /^CC-\d+$/;
const text = (v: unknown): v is string => typeof v === 'string' && v !== '';
/** Which car a row of a list is about: its car's id, else the booking or the record that names the car (public.car_refs finds
 *  it), else null. Only a row that shows a car counts: a list of payments without a car column gets no car filter. */
export function carRef(row: object): string | null {
  const r = row as Record<string, unknown>;
  for (const k of ['vehicle_id', 'car_id', 'vehicleId', 'vehicle', 'car']) {
    const x = r[k], id = x && typeof x === 'object' ? (x as { id?: unknown }).id : x;
    if (text(id) && UUID.test(id)) return id;
  }
  if (!['vehicle_name', 'car_name', 'vehicle', 'vehicle_label', 'car', 'cars', 'plate', 'car_code', 'make'].some((k) => k in r)) return null;
  for (const k of ['booking_number', 'booking', 'number', 'booking_id', 'id']) if (text(r[k]) && (UUID.test(r[k]) || NUMBER.test(r[k]))) return r[k];
  return null;
}
/** The cars of a list's rows, or null when none of them shows a car. */
export function carRefs(rows: readonly object[]): Array<string | null> | null {
  const refs = rows.map(carRef);
  return refs.some(Boolean) ? refs : null;
}
/** A list gets the filter from this many rows on; a shorter one is read at a glance. */
export const CAR_FILTER_ROWS = 5;
