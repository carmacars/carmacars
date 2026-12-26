// REQ-1078: the one search and filter every staff car list and car picker uses (web and app). Pure, so it is tested alone.
export type CarFacts = { id: string; make: string; model: string; year: number | null; trim: string | null; plate: string | null; code: string | null; fleet: string | null;
  group: 'company' | 'partner' | 'owner'; whose_id: string; whose: string; /** REQ-1356: the labels of its classes (Economy, SUV ...) */ classes?: string[];
  /** a lead that names a car in words (typed.ts): every car that fits what it says; none: car not recognized */ fits?: CarFacts[] };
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
  for (const c of cars) { const f = index.get(c.id); if (f?.whose_id && !seen.has(f.whose_id) && f.group !== 'company') seen.set(f.whose_id, { label: f.whose, group: f.group }); }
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
  if (!f?.whose_id) return false; // no car, or the lead's own car: nobody's here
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
/** The make field's choice for the leads whose words name no car we know: they stay in reach while a car is chosen. */
export const NO_CAR = 'none';
/** The choice after one field changes: another make drops the model, which belongs to the old make; "Car not recognized" stands alone. */
export const withCarChoice = (c: CarChoice, k: keyof CarChoice, v: string): CarChoice => (k === 'make' && v === NO_CAR ? { ...NO_CAR_CHOICE, make: v }
  : { ...c, ...(k === 'make' ? { model: '' } : c.make === NO_CAR ? { make: '' } : {}), [k]: v });

export function carPasses(f: CarFacts | undefined, c: CarChoice): boolean {
  if (!carChosen(c)) return true;
  if (c.make === NO_CAR) return !carsOf(f).length;
  return carsOf(f).some((x) => (!c.whose || inWhose(x, c.whose)) && (!c.make || x.make === c.make) && (!c.model || x.model === c.model) && (!c.cls || (x.classes ?? []).includes(c.cls)));
}
/** The cars a row stands for: its own car, or every car that fits a lead's words. */
export const carsOf = (f: CarFacts | undefined): CarFacts[] => f?.fits ?? (f ? [f] : []);

export type CarOption = { key: string; label: string };
export type CarFacets = Record<keyof CarChoice, CarOption[]>;
/** What each field offers for these cars, with how many rows it leaves given the other fields. Only "all" means nothing to choose. */
export function carFacets(facts: ReadonlyArray<CarFacts | undefined>, c: CarChoice): CarFacets {
  const rows = facts.map(carsOf).filter((cars) => cars.length);
  const free = c.make === NO_CAR ? { ...c, make: '' } : c;
  // the cars of each row that the other fields leave: a lead's words can fit several, and the row counts once for each choice
  const left = (k: keyof CarChoice) => rows.map((cars) => cars.filter((f) => carPasses(f, k === 'make' ? { ...free, make: '', model: '' } : { ...free, [k]: '' })));
  const count = (k: keyof CarChoice, keys: (f: CarFacts) => string[], label: (key: string, f: CarFacts) => string): CarOption[] => {
    const m = new Map<string, { label: string; n: number }>();
    for (const cars of left(k)) {
      const own = new Map(cars.flatMap((f) => keys(f).filter(Boolean).map((key) => [key, f] as const)));
      for (const [key, f] of own) { const x = m.get(key); if (x) x.n += 1; else m.set(key, { label: label(key, f), n: 1 }); }
    }
    if (free[k] && !m.has(free[k])) m.set(free[k], { label: free[k], n: 0 });
    return [...m].map(([key, x]) => ({ key, label: `${x.label} (${x.n})` })).sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true }));
  };
  const inGroup = left('whose');
  const known = rows.flat().filter((f) => f.whose_id); // not a lead's own car
  const counted = (key: string, label: string) => ({ key, label: `${label} (${inGroup.filter((cars) => cars.some((f) => inWhose(f, key))).length})` });
  const whose = whoseChoices(known.map((f) => ({ id: f.id, label: '' })), new Map(known.map((f) => [f.id, f] as const))).slice(1).map((o) => counted(o.key, o.label));
  // the choice in force stays in its field, also over a list with none of those cars or with one partner (no "All partner cars" then)
  if (c.whose && !whose.some((o) => o.key === c.whose)) whose.push(counted(c.whose, GROUP_WORDS[c.whose] ?? 'The chosen owner or partner'));
  const make = count('make', (f) => [f.make], (k) => k);
  const lost = facts.filter((f) => f?.fits && !f.fits.length).length;
  if (lost || c.make === NO_CAR) make.push({ key: NO_CAR, label: `Car not recognized (${lost})` });
  return { whose: whose.length > 1 || c.whose ? whose : [], make,
    model: count('model', (f) => [f.model], (k, f) => (free.make ? k : `${f.make} ${k}`)), cls: count('cls', (f) => f.classes ?? [], (k) => k) };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NUMBER = /^CC-\d+$/;
const text = (v: unknown): v is string => typeof v === 'string' && v !== '';
/** Which car a row of a list is about: its car's id, else the booking or the record that names the car (public.car_refs finds
 *  it), else null. Only a row that shows a car counts: a list of payments without a car column gets no car filter. */
export function carRef(row: object): string | null {
  const r = row as Record<string, unknown>;
  if (text(r.car_ref)) return r.car_ref; // a lead: typed.ts wordsRef, or the car it holds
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
