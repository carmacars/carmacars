// One make, one model family, one trim and one body per car (release 48 AN, migration 3151; the same rule as
// app.car_identity and app.car_body in the database, which applies it on every save). The owner, November 20: the car
// filters showed "CLA 250" and "CLA-Class" (and "3 Series" and "330i") as separate models. Filters and facets group by the
// family; the trim is a detail.
// Portable (other brand builds): relative imports only, no framework; model-family.ts holds the Mercedes-Benz and BMW codes.
import { modelFamily } from './model-family.ts';
import { MAKE_NAMES, MODEL_FAMILIES } from './car-identity-data.ts';

export interface CarIdentity { make: string; model: string; trim: string | null; known: boolean | null }

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
export const carKey = (s: string | null | undefined) => (s ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, '');

/** The make as we write it ("Mercedes", "MB", "mercedes benz" -> Mercedes-Benz); an unknown make as typed. */
export function carMake(make: string | null | undefined): string {
  const m = clean(make);
  const k = carKey(m);
  return MAKE_NAMES[k] ?? nearMake(k) ?? m;
}

/** True when a and b differ by one typed letter: one wrong, one missing or one extra (the same rule as app.car_key_near). */
export function oneLetterApart(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  const [lo, hi] = a.length < b.length ? [a, b] : [b, a];
  return lo.slice(i) === hi.slice(i + 1);
}

/** A typo of a make we know ("Mecedes Benz", "Toyata"): the one make a name of six letters or more is one letter from, else null.
 *  Short names are left alone (Kia, Ram, Ford, Audi are real words one letter from other names). Guards the filter lists
 *  against near-duplicate makes (REQ-1155). */
function nearMake(key: string): string | null {
  if (key.length < 6) return null;
  const hits = new Set<string>();
  for (const [k, make] of Object.entries(MAKE_NAMES)) if (k.length >= 6 && oneLetterApart(key, k)) hits.add(make);
  return hits.size === 1 ? [...hits][0]! : null;
}

const TRIM_CODES = new Set(['SLE', 'SLT', 'SEL', 'SE', 'LE', 'XLE', 'XSE', 'LX', 'EX', 'EX-L', 'LT', 'LS', 'LTZ', 'XLT', 'AWD', 'FWD', 'RWD', '4WD', 'ESV', 'HSE',
  'SV', 'SR5', 'TRD', 'GTS', 'GT', 'RS', 'GS-P', 'GS', 'GX', 'GXL', 'SXT', 'RT', 'R/T', 'SRT', 'AT4', 'XL', 'ST', 'SR', 'SL', 'S']);

/** Each word once (case-insensitive), 4MATIC in capitals (0520's mf_join). */
function joinWords(words: string[]): string | null {
  const seen: string[] = [];
  for (const w of words) if (w && !seen.some((x) => x.toUpperCase() === w.toUpperCase())) seen.push(/^4matic\+?$/i.test(w) ? w.toUpperCase() : w);
  return seen.length ? seen.join(' ') : null;
}

/** The trim as one spelling: 4M -> 4MATIC, GC -> Gran Coupe (BMW), trim codes in capitals, the family not repeated. */
export function carTrimClean(make: string, family: string | null, trim: string | null | undefined): string | null {
  let t = clean(trim);
  if (!t) return null;
  t = t.replace(/(\d)-4M(\+?)(?=\s|$)/gi, '$1 4MATIC$2').replace(/(^|\s)4M(\+?)(?=\s|$)/gi, '$14MATIC$2');
  if (make.toUpperCase() === 'BMW') t = t.replace(/(^|\s)GC(?=\s|$)/g, '$1Gran Coupe');
  if (family && t.length > family.length && carKey(t.slice(0, family.length)) === carKey(family) && t[family.length] === ' ')
    t = (family === 'AMG GT' ? 'GT' + t.slice(family.length) : t.slice(family.length)).trim();
  return joinWords(t.split(' ').filter(Boolean).map((w) => (TRIM_CODES.has(w.toUpperCase()) && w !== w.toUpperCase() && !/\d/.test(w) && w.length <= 4 ? w.toUpperCase() : w)));
}

const familiesOf = (make: string) => (MODEL_FAMILIES[make] ?? []).map((f) => (typeof f === 'string' ? { family: f, aliases: [] as string[] } : { family: f[0], aliases: f[1] }));

/** REQ-1377: a model typed as the make ("Elantra" "N") is that model of its one make (Hyundai, Elantra N); any other car as it is.
 *  The same rule as app.car_make_model in the database (7729), which applies it on every save. */
export function carMakeModel(make: string | null | undefined, model: string | null | undefined): { make: string; model: string } {
  const mk = carMake(make), mo = clean(model), asIs = { make: mk, model: mo };
  if (!carKey(mk) || !mo || Object.values(MAKE_NAMES).includes(mk)) return asIs;
  const full = carKey(mo).startsWith(carKey(mk)) ? mo : `${mk} ${mo}`;
  const w = full.split(' ');
  for (let k = w.length; k >= 1; k--) {
    const head = carKey(w.slice(0, k).join(' '));
    // the family must take in the whole "make"; three characters or fewer are too short to be sure
    if (head.length < Math.max(carKey(mk).length, 4)) break;
    const owners = Object.keys(MODEL_FAMILIES).filter((m) => familiesOf(m).some((f) => [f.family, ...f.aliases].some((a) => carKey(a) === head)));
    if (owners.length) return owners.length === 1 ? { make: owners[0]!, model: full } : asIs;
  }
  return asIs;
}

/** The make, model family, trim and whether the family is one we know (null: a make we keep no families for). */
export function carIdentity(make: string | null | undefined, model: string | null | undefined, trim: string | null | undefined): CarIdentity {
  const { make: mk, model: mo } = carMakeModel(make, model), tr = clean(trim) || null;
  if (!mo) return { make: mk, model: model ?? '', trim: trim ?? null, known: null };
  if (mk === 'Mercedes-Benz' || mk === 'BMW') {
    let f = modelFamily(mk, mo, tr);
    // a family typed with the trim after it ("CLA-Class CLA250", "3 Series 330i")
    if (!f.known) {
      const w = mo.split(' ');
      for (let k = w.length - 1; k >= 1; k--) {
        const head = w.slice(0, k).join(' ');
        // only a family name itself (no code: "C 300 something" stays as typed, as 0520 wants)
        const h = modelFamily(mk, head, null);
        if (h.known && !h.trim) { f = modelFamily(mk, head, [w.slice(k).join(' '), tr].filter(Boolean).join(' ')); break; }
      }
    }
    return { make: mk, model: f.model, trim: carTrimClean(mk, f.model, f.trim), known: f.known };
  }
  const fams = familiesOf(mk);
  const w = mo.split(' ');
  for (let k = w.length; k >= 1; k--) {
    const head = carKey(w.slice(0, k).join(' '));
    const hit = fams.filter((f) => carKey(f.family) === head || f.aliases.some((a) => carKey(a) === head)).sort((a, b) => b.family.length - a.family.length)[0];
    if (hit) return { make: mk, model: hit.family, trim: carTrimClean(mk, hit.family, [w.slice(k).join(' '), tr].filter(Boolean).join(' ')), known: true };
  }
  return { make: mk, model: mo, trim: carTrimClean(mk, mo, tr), known: fams.length ? false : null };
}

/** REQ-1377: a model cut in two ("Santa" with the trim "Fe") in one piece; any other car as it is. The same rule as
 *  app.car_model_whole in the database (7741), which applies it on every save. */
export function carModelWhole(make: string, model: string, trim: string | null | undefined): { model: string; trim: string | null } {
  const mk = carMake(make), mo = clean(model), w = clean(trim).split(' '), asIs = { model, trim: trim ?? null };
  const names = familiesOf(mk).flatMap((f) => [f.family, ...f.aliases]).map(carKey);
  if (!mo || !w[0] || !names.length || carIdentity(mk, mo, null).known) return asIs;
  for (let k = w.length; k >= 1; k--) {
    const head = `${mo} ${w.slice(0, k).join(' ')}`;
    // as we write it: "F" "150" is F-150
    if (names.includes(carKey(head))) return { model: familiesOf(mk).find((f) => carKey(f.family) === carKey(head))?.family ?? head, trim: w.slice(k).join(' ') || null };
  }
  return asIs;
}

/** One body name: Sedan, Coupe, Convertible, SUV, Hatchback, Wagon, Minivan, Pickup truck, Van (or the value as typed). */
export function carBody(body: string | null | undefined): string | null {
  const b = clean(body);
  if (!b) return body ?? null;
  const k = b.toUpperCase();
  if (/(PICKUP|TRUCK|CREW ?CAB|SUPERCREW)/.test(k)) return 'Pickup truck';
  if (/(MINIVAN|MPV ?$|PEOPLE CARRIER)/.test(k) && !/SPORT UTILITY/.test(k)) return 'Minivan';
  if (/(SUV|SPORT UTILITY|CROSSOVER|UTILITY)/.test(k)) return 'SUV';
  if (/(CONVERTIBLE|CABRIO|ROADSTER|SPIDER|SPYDER|VOLANTE)/.test(k)) return 'Convertible';
  if (/(COUPE|COUPÉ)/.test(k)) return 'Coupe';
  if (/(HATCH|LIFTBACK|SPORTBACK)/.test(k)) return 'Hatchback';
  if (/(WAGON|ESTATE|TOURING|AVANT)/.test(k)) return 'Wagon';
  if (/(SEDAN|SALOON)/.test(k)) return 'Sedan';
  if (/\bVAN\b/.test(k)) return 'Van';
  return b;
}

/** One car per name ("Mercedes-Benz C-Class" once, not once for each of our seven), the first of each. */
export function onePerModel<T extends { make: string; model: string }>(cars: T[]): T[] {
  const seen = new Set<string>();
  return cars.filter((c) => { const k = `${c.make} ${c.model}`.toLowerCase(); return !seen.has(k) && !!seen.add(k); });
}

/** The name a make and model slug of an address stands for ("honda", "cr-v" is Honda CR-V); a model we do not list is title case. */
export function nameOfSlugs(make: string, model: string): string {
  const words = (s: string) => s.split('-').filter(Boolean).map((w) => (/\d/.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
  const mk = carMake(words(make));
  const names = (MODEL_FAMILIES[mk] ?? []).flatMap((f) => (typeof f === 'string' ? [f] : [f[0], ...f[1]]));
  return `${mk} ${names.find((n) => carKey(n) === carKey(model)) ?? words(model).replace(/ (Class|E)$/, '-$1')}`;
}

/** The cars grouped by make and model family (the filters' options: families only, the trim is a detail). */
export function familyGroups<T extends { make: string; model: string; trim?: string | null; model_family?: string | null }>(cars: T[]): Array<{ make: string; families: Array<{ model: string; count: number }> }> {
  const makes = new Map<string, Map<string, number>>();
  for (const c of cars) {
    if (!c.make || !c.model) continue;
    const id = carIdentity(c.make, c.model, c.trim ?? null);
    const fams = makes.get(id.make) ?? new Map<string, number>();
    // the database's family when the row carries it (3151), else the same rule here
    const fam = c.model_family || id.model;
    fams.set(fam, (fams.get(fam) ?? 0) + 1);
    makes.set(id.make, fams);
  }
  const by = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });
  return [...makes.entries()].sort(([a], [b]) => by(a, b))
    .map(([make, fams]) => ({ make, families: [...fams.entries()].sort(([a], [b]) => by(a, b)).map(([model, count]) => ({ model, count })) }));
}

/** Models sold only as electric cars: a listing entered as gasoline is shown as electric (a Taycan has no tank). */
const ELECTRIC_ONLY = /^(taycan|model [3sxy]|cybertruck|id\.4|ioniq [56]|ev6|q4 e-tron|e-tron( gt)?|i4|i7|ix|eq[abcesv]( suv)?|lyriq|spectre|mustang mach-e|bolt|leaf|ariya)$/i;

/** A misspelt model of a make we keep no list for. */
const MODEL_SPELLING: Record<string, string> = { HURACON: 'Huracan', HURRICAN: 'Huracan', AVENTADORE: 'Aventador', CULINAN: 'Cullinan', CULLINEN: 'Cullinan' };

/** REQ-1317: the car as a visitor reads it, whatever was typed on the listing: a model written as the make ("Elantra" "N"), a
 *  model cut in two ("Santa" with the trim "Fe"), one wrong letter ("Huracon"), a make's typo, an electric car entered as
 *  gasoline. Only what is shown changes: the listing, its address and its code stay as they are. */
export function carShown<T extends { make: string; model: string; trim?: string | null; model_family?: string | null; fuel?: string | null }>(c: T): T {
  let make = carMake(c.make), model = clean(c.model), trim = clean(c.trim) || null, fixed = false;
  const spelt = MODEL_SPELLING[carKey(model)];
  if (spelt) { model = spelt; fixed = true; }
  const all = (m: string) => familiesOf(m).flatMap((f) => [f.family, ...f.aliases]);
  // the "make" is a model of one make we know
  if (carMakeModel(make, model).make !== make) { const id = carIdentity(make, model, trim); make = id.make; model = id.model; trim = id.trim; fixed = true; }
  const names = all(make), known = (m: string) => names.find((n) => carKey(n) === carKey(m));
  if (names.length && !known(model)) {
    const whole = carModelWhole(make, model, trim);
    const near = carKey(model).length >= 6 && !carIdentity(make, model, trim).known ? names.filter((n) => carKey(n).length >= 6 && oneLetterApart(carKey(n), carKey(model))) : [];
    if (whole.model !== model) { model = known(whole.model) ?? whole.model; trim = whole.trim; fixed = true; }
    else if (near.length === 1) { model = near[0]!; fixed = true; }
  }
  const fuel = c.fuel === 'gasoline' && ELECTRIC_ONLY.test(model) ? 'electric' : c.fuel;
  if (!fixed && make === c.make && fuel === c.fuel) return c;
  return { ...c, make, model, ...(c.trim !== undefined || trim ? { trim } : {}), ...(fixed && c.model_family ? { model_family: carIdentity(make, model, trim).model } : {}), ...(c.fuel !== undefined ? { fuel } : {}) };
}
