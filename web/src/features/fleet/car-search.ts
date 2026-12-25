// What people type and tick to find a car (REQ-1317), once for the fleet page, the which-car quiz, the site search and the
// app: "8 seater", "van", "EV", "truck", "chevy" and "benz" find cars, about ten plain colours, and automatic or manual.
// No imports: the app's Cars tab reads this file as it is (REQ-844).

export interface SearchCar { make: string; model: string; year?: number | null; trim?: string | null; body_style?: string | null; fuel: string; classes: string[]; seats: number | null;
  transmission: string | null; colour?: string | null; car_code?: string | null }

/** Automatic unless the car is recorded as a manual: a CVT and a dual-clutch are automatics, and so is nearly every car
 *  whose gearbox was left blank, so a blank never hides a car. The car page shows no gearbox at all when it is blank. */
export const gearboxOf = (t: string | null | undefined): 'Automatic' | 'Manual' =>
  (/manual|stick/i.test(t ?? '') && !/auto/i.test(t ?? '') ? 'Manual' : 'Automatic');

const COLOURS: Array<[string, RegExp]> = [
  ['Black', /black|ebony|onyx/i], ['White', /white|ivory|pearl/i], ['Silver', /silver|platinum|metal\b/i], ['Grey', /gr[ae]y|graphite|charcoal|gunmetal/i],
  ['Blue', /blue|navy|teal/i], ['Red', /red|burgundy|maroon/i], ['Green', /green/i], ['Yellow', /yellow|gold/i], ['Orange', /orange|copper|bronze/i], ['Brown', /brown|beige|tan\b|champagne/i], ['Purple', /purple|violet/i]
];
/** The plain colour of a paint name ("Obsidian Black" is Black); a name we cannot place is Other, no colour is ''. */
export function colourGroup(name: string | null | undefined): string {
  const n = (name ?? '').trim();
  return n ? COLOURS.find(([, re]) => re.test(n))?.[0] ?? 'Other' : '';
}

const isVan = (c: SearchCar) => c.classes.includes('van') || /\bvan\b|minivan/i.test(c.body_style ?? '');
const isTruck = (c: SearchCar) => c.classes.includes('pickup') || /pickup|truck/i.test(c.body_style ?? '');
const fuelIs = (c: SearchCar, w: string) => c.fuel.toLowerCase().includes(w);
const makeIs = (m: string) => (c: SearchCar) => c.make.toLowerCase() === m;
type Rule = (c: SearchCar) => boolean;
const WORDS: Array<[RegExp, Rule]> = [
  [/^(mini)?vans?$/, isVan], [/^(trucks?|pickups?)$/, isTruck], [/^(evs?|electrics?)$/, (c) => fuelIs(c, 'electric')], [/^hybrids?$/, (c) => fuelIs(c, 'hybrid')],
  [/^(chevy|chevys|chev)$/, makeIs('chevrolet')], [/^(benz|merc|mercs|mb|mercedes)$/, makeIs('mercedes-benz')], [/^(bimmer|beemer)s?$/, makeIs('bmw')],
  [/^(vw|volkswagon)$/, makeIs('volkswagen')], [/^lambos?$/, makeIs('lamborghini')], [/^(rolls|rr)$/, makeIs('rolls-royce')], [/^caddy$/, makeIs('cadillac')],
  [/^(vette|vettes)$/, (c) => /corvette/i.test(c.model)], [/^(convertibles?|cabrio|cabriolet|droptop)$/, (c) => c.classes.includes('convertible') || /convertible/i.test(c.body_style ?? '')],
  [/^(automatic|auto)$/, (c) => gearboxOf(c.transmission) === 'Automatic'], [/^(manual|stick)$/, (c) => gearboxOf(c.transmission) === 'Manual']
];
/** Words that say nothing about which car ("a van for rent"). */
const NOISE = new Set(['a', 'an', 'the', 'car', 'cars', 'rental', 'rentals', 'rent', 'for', 'with', 'in', 'to', 'and', 'or', 'toronto']);
const SEATS = /\b(\d{1,2})\s*-?\s*(?:seaters?|seats?|passengers?|people|persons?)\b/g;

/** The rule a search makes: every part of what was typed must fit the car. */
export function searchRule(typed: string, labels: Record<string, string> = {}): Rule {
  const rules: Rule[] = [];
  const rest = typed.toLowerCase().replace(SEATS, (_, n: string) => { const k = Number(n); rules.push(k <= 2 ? (c) => c.seats === k : (c) => (c.seats ?? 0) >= k); return ' '; }).replace(/\bpick[\s-]up\b/g, 'pickup').replace(/\bmini[\s-]van/g, 'minivan');
  const all = rest.split(/\s+/).filter(Boolean), said = all.filter((w) => !NOISE.has(w));
  for (const w of said) {
    const known = WORDS.find(([re]) => re.test(w));
    if (known) { rules.push(known[1]); continue; }
    rules.push((c) => {
      const hay = ' ' + [c.year, c.make, c.model, c.trim, c.body_style, c.fuel, c.colour, c.car_code, ...c.classes.map((k) => labels[k] ?? k)].filter(Boolean).join(' ').toLowerCase();
      return w.length <= 2 ? hay.includes(' ' + w) : hay.includes(w) || (w.length > 3 && w.endsWith('s') && hay.includes(w.slice(0, -1)));
    });
  }
  return (c) => rules.every((r) => r(c));
}

/** The words a car also answers to in the site search ("8 seater", "van", "ev", "chevy"). */
export function carWords(c: SearchCar): string {
  const say: Array<[boolean, string]> = [[isVan(c), 'van minivan'], [isTruck(c), 'truck pickup'], [fuelIs(c, 'electric'), 'electric ev'], [makeIs('chevrolet')(c), 'chevy'],
    [makeIs('mercedes-benz')(c), 'mercedes benz merc'], [makeIs('volkswagen')(c), 'vw'], [makeIs('bmw')(c), 'bimmer beemer'], [makeIs('lamborghini')(c), 'lambo']];
  return [c.seats ? `${c.seats} seater ${c.seats} seats ${c.seats} passenger` : '', ...say.filter(([y]) => y).map(([, w]) => w)].filter(Boolean).join(' ');
}
