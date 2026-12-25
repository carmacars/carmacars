import type { CarFacts } from './model.ts';

// REQ-1356: a lead names a car in words ("2022 toyota corola", "Honda CR-V or RAV4", a car code), so the car filter reads the
// make, model and class out of them. Plain code against our own cars: no guess. Words that name no car we know give no car,
// and the lead is offered under "Car not recognized".
// A row's ref (carRef) is then "lead|words", or "own|words" for the car of a person who wants to list it: nobody here owns it.
export const wordsRef = (words: string | null | undefined, own = false): string => `${own ? 'own' : 'lead'}|${(words ?? '').replace(/\s+/g, ' ').trim()}`;
export const isWords = (ref: string): boolean => /^(lead|own)\|/.test(ref);

const norm = (s: string) => ` ${s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, ' ').trim()} `;
/** "CR-V", "crv" and "cr v" are one name, and so are "RAV4" and "rav 4". */
const pattern = (name: string) => { const parts = norm(name).match(/[a-z]+|\d+/g) ?? []; return parts.join(parts.join('').length > 2 ? ' ?' : ''); }; // "a 4 day trip" is no A4
const word = (p: string) => new RegExp(` (?:${p})(?= )`, 'g');

const MAKE_ALSO: Record<string, string> = { chevrolet: 'chevy|chev', volkswagen: 'vw', 'mercedes-benz': 'mercedes|merc|benz', bmw: 'bimmer|beamer', 'land rover': 'range rover' };
/** Names that are also ordinary words or numbers count only beside their make. */
const PLAIN = new Set(['soul', 'escape', 'focus', 'edge', 'fusion', 'journey', 'compass', 'pilot', 'accord', 'kicks', 'explorer', 'rogue', 'golf', 'fit', 'spark', 'charger', 'challenger', 'discovery', 'sport', 'encore',
  'envision', 'mirage', 'legacy', 'ranger', 'transit', 'express', 'odyssey', 'venture', 'insight', 'passport', 'expedition', 'navigator', 'quest', 'note', 'leaf', 'cube', 'dart', 'patriot', 'liberty', 'renegade', 'outback', 'forester', 'ghost', 'ram', 'mini', 'smart']);
const CLASS_WORDS: Record<string, string> = { suv: 'suvs?|crossover', sedan: 'sedans?', van: 'vans?|minivans?|mini vans?', coupe: 'coupes?', convertible: 'convertibles?|cabriolet', exotic: 'exotics?|supercar', pickup: 'pickup truck|pick up truck|truck' };

type Name = { make: string; model: string; at: RegExp; alone: boolean };
type Names = { makes: Array<{ make: string; at: RegExp; alone: boolean }>; models: Name[]; classes: Array<{ label: string; at: RegExp; say: string }>; codes: Map<string, CarFacts>; cars: CarFacts[] };
const read = new WeakMap<object, Names>();
function namesOf(index: ReadonlyMap<string, CarFacts>): Names {
  const kept = read.get(index);
  if (kept) return kept;
  const cars = [...index.values()];
  const makes = [...new Set(cars.map((c) => c.make))].filter(Boolean).map((make) => {
    const also = MAKE_ALSO[make.toLowerCase()];
    return { make, at: word(pattern(make) + (also ? `|${also}` : '')), alone: !PLAIN.has(make.toLowerCase()) };
  });
  const models = [...new Map(cars.filter((c) => c.make && c.model).map((c) => [`${c.make}|${c.model}`, c])).values()].map((c) => {
    const flat = norm(c.model).replace(/ /g, ''), klass = /^([a-z]+) class$/.exec(norm(c.model).trim()), series = /^(\d) series$/.exec(norm(c.model).trim());
    // "C300" is a C-Class and "M850i" an 8 Series: people type the badge
    const p = klass ? `${klass[1]} ?class|${klass[1]}\\d{2,3}[a-z]?${klass[1]!.length > 2 ? `|${klass[1]}` : ''}` : series ? `${series[1]} series|m${series[1]}\\d\\d[a-z]*|${series[1]}\\d\\d(?:i|xi|ix|d|e)` : pattern(c.model);
    return { make: c.make, model: c.model, at: word(p), alone: (klass ? klass[1]! : flat).length > 2 && !series && !/^\d+$/.test(flat) && !PLAIN.has(c.model.toLowerCase()) };
  }).sort((a, b) => b.model.length - a.model.length); // "Elantra N" is read before "Elantra"
  const classes = [...new Set(cars.flatMap((c) => c.classes ?? []))].map((label) => {
    const p = CLASS_WORDS[label.toLowerCase()];
    return { label, at: word(p ?? `${pattern(label)} (?:cars?|class|vehicles?|rentals?|models?)`), say: p ? (label.toLowerCase() === 'pickup' ? 'Pickup truck' : label) : `${label} class` };
  });
  const names = { makes, models, classes, cars, codes: new Map(cars.filter((c) => c.code).map((c) => [norm(c.code!).trim(), c] as const)) };
  read.set(index, names);
  return names;
}

export type Said = { /** the one car its code names */ car?: CarFacts; /** every car that fits */ fits: CarFacts[]; /** what was read, in words that read the same again */ say: string };
/** What some words say about a car: a car code, else makes and models, else a class. */
export function readWords(words: string, index: ReadonlyMap<string, CarFacts>): Said {
  const n = namesOf(index);
  let t = norm(words);
  for (const m of t.matchAll(/ (cc [a-z0-9]{4})(?= )/g)) { const car = n.codes.get(m[1]!); if (car) return { car, fits: [car], say: car.code! }; }
  const said = new Set(n.makes.filter((m) => t.search(m.at) >= 0).map((m) => m.make));
  const fits: CarFacts[] = [], say: string[] = [], done = new Set<string>();
  for (const m of n.models) {
    if (!(m.alone || said.has(m.make)) || t.search(m.at) < 0) continue;
    t = t.replace(m.at, ' |');
    done.add(m.make);
    say.push(`${m.make} ${m.model}`);
    fits.push(...n.cars.filter((c) => c.make === m.make && c.model === m.model));
  }
  // a make alone ("any Toyota", or a model we do not have): its cars, under no model
  for (const m of n.makes) if (m.alone && !done.has(m.make) && t.search(m.at) >= 0) { say.push(m.make); fits.push(...n.cars.filter((c) => c.make === m.make).map((c) => ({ ...c, model: '' }))); }
  if (!fits.length) for (const k of n.classes) if (t.search(k.at) >= 0) { say.push(k.say); fits.push(...n.cars.filter((c) => c.classes?.includes(k.label)).map((c) => ({ ...c, make: '', model: '', classes: [k.label] }))); }
  return { fits, say: say.join(', ') };
}

/** The facts of a row whose ref is words. */
export function wordFacts(ref: string, index: ReadonlyMap<string, CarFacts>): CarFacts {
  const own = ref.startsWith('own|'), { fits } = readWords(ref.slice(ref.indexOf('|') + 1), index);
  return { id: ref, make: '', model: '', year: null, trim: null, plate: null, code: null, fleet: null, group: 'owner', whose_id: '', whose: '', fits: own ? fits.map((c) => ({ ...c, whose_id: '', whose: '' })) : fits };
}

/** Whose cars fit, in a few words: "Ours 2, 01 Motors 1". Owners' cars count as ours, unnamed. */
export function fitWords(fits: readonly CarFacts[]): string {
  const n = new Map<string, number>();
  for (const c of fits) { const who = c.group === 'partner' ? c.whose : 'Ours'; n.set(who, (n.get(who) ?? 0) + 1); }
  return [...n].sort((a, b) => Number(b[0] === 'Ours') - Number(a[0] === 'Ours') || a[0].localeCompare(b[0])).map(([who, k]) => `${who} ${k}`).join(', ');
}
