// REQ-1316: what a visitor's words mean, before the planner (rules.ts) reads them: spelling slips, slang and a little French made plain,
// and the cars, makes and models a message names, also the ones we do not have. Plain code, no model. Pure.
import type { FleetCar, Turn } from './agent.ts';

const OPENER = /^(?:(?:(?:good|great) (?:question|pick|choice)|(?:happy|glad) to help|sure(?: thing)?|great|of course|absolutely|certainly|no problem|no worries|thanks|thank you|yes|hi|hello|got it|okay|ok|perfect|sorry|carmacars automatic reply)\s*[.,!:]+\s*)+/i;
const start = (s: string) => s.trim().replace(OPENER, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** REQ-1158: two answers that say the same, also behind another opener ("Good question.", "Sure."). whole: every word counts, not only the
 *  start: a price list on the same dates starts like the last one. */
export const sameAnswer = (a: string, b: string, whole = false): boolean => (whole ? start(a) === start(b) : start(a).slice(0, 60) === start(b).slice(0, 60));
/** The assistant's last answer in this chat, without its greeting. */
export const lastAi = (history: Turn[]) => [...history].reverse().find((t) => t.sender === 'ai' && !(t.meta as { greeting?: boolean } | undefined)?.greeting);

/** Edits between two words (a swap of two letters counts once). */
export function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
  }
  return d[a.length]![b.length]!;
}
/** The one word of a list this word is a slip of: same first letter, one edit up to 6 letters, two from 7. */
const slipOf = (w: string, list: string[]): string | undefined => {
  let best: string | undefined, at = (w.length >= 7 ? 2 : 1) + 1;
  for (const x of list) if (x[0] === w[0] && Math.abs(x.length - w.length) < at) { const n = editDistance(w, x); if (n < at) { best = x; at = n; } }
  return best;
};

const CALENDAR = ['january', 'february', 'september', 'october', 'november', 'december', 'sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'tomorrow'];
const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const PLAIN: Array<[RegExp, string]> = [
  [/\b(tmrw|tmrow|tmr|tmw|2moro|2morrow|2mrw|demain)\b/g, 'tomorrow'], [/\baujourd ?'?hui\b/g, 'today'],
  [/\bjanvier\b/g, 'january'], [/\bfevrier\b/g, 'february'], [/\bmars\b(?=\s*\d|$)|(?<=\d )mars\b/g, 'march'], [/\bavril\b/g, 'april'], [/\bjuin\b/g, 'june'], [/\bjuillet\b/g, 'july'], [/\baout\b/g, 'august'],
  [/\bjours?\b/g, 'days'], [/\bsemaines?\b/g, 'weeks'], [/\bvoitures?\b/g, 'car'], [/\blouer\b/g, 'rent'], [/\bcombien\b/g, 'how much'], [/(\d)\s*places\b/g, '$1 seats'], [/\bpersonnes\b/g, 'people'],
  [/\b(?:du|de|le)\s+(\d{1,2})\s+(?:au|a|jusqu'?au)\s+(\d{1,2})\b/g, 'from $1 to $2'],
  [/\b(ppl|pax|persons?|peoples|passagers|psgr?s?|passangers?|passengers?)\b/g, 'people'], [/\bseaters?\b|\bseatrer\b|\bsitters?\b/g, 'seater'],
  [/\b(liscen[cs]e|liscen[cs]|licens|lisen[cs]e|lic[ei]n[cs]e?)\b/g, 'licence'], [/\bretun(e|ing)?\b|\bretrun\b|\bretern\b/g, 'return'],
  [/\b(avail|availble|avalible|availible|avaliable|avialable)\b/g, 'available'], [/\bhw much\b|\bhowmuch\b/g, 'how much'], [/\bcoast\b(?= (for|of|to))/g, 'cost'],
  [/\blook(?:in|img|ng|ig|igng|inf)\b/g, 'looking'], [/\bbusco\b/g, 'looking for'], [/\b(?:carro|coche|auto|whip|ride)s?\b(?!s? ?(?:share|hail))/g, 'car'], [/\b(?:alquilar|rentar)\b/g, 'rent'], [/\bcuanto\b/g, 'how much'], [/\bpersonas\b/g, 'people'], [/\bdias\b/g, 'days'],
  [/\bbe+t?w+e+n+e?\b/g, 'between'], [/\bcouple (of )?(?=day|night|week)/g, '2 ']
];
/** A message in plain words: lower case, no accents, common slips and French car words in English. Numbers in words become digits before what they count. */
export function plain(text: string): string {
  let t = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘`]/g, "'").replace(/\\([.!?,-])/g, '$1');
  for (const [re, to] of PLAIN) t = t.replace(re, to);
  t = t.replace(new RegExp(`\\b(${NUMBERS.join('|')})(?=[\\s-]*(?:people|seats?|seater|adults?|kids|children|of us|days?|nights?|weeks?|months?|hours?)\\b)`, 'g'), (w) => String(NUMBERS.indexOf(w)));
  return t.replace(/\b[a-z]{6,10}\b/g, (w) => (CALENDAR.includes(w) ? w : slipOf(w, CALENDAR) ?? w));
}

/** Makes: the plain words, the name we write, and what people type for it. */
const MAKES: Array<[canon: string, name: string, also?: string]> = [
  ['mercedes benz', 'Mercedes-Benz', 'mercedes|merc|mercs|benz|mercedez|mb'], ['chevrolet', 'Chevrolet', 'chevy|chev|chevi|chevvy'], ['volkswagen', 'Volkswagen', 'vw|volks|volkswagon'],
  ['bmw', 'BMW', 'beemer|bimmer|beamer'], ['cadillac', 'Cadillac', 'caddy|caddie'], ['lamborghini', 'Lamborghini', 'lambo|lambos'], ['rolls royce', 'Rolls-Royce', 'rolls|rr'], ['land rover', 'Land Rover'],
  ['toyota', 'Toyota'], ['honda', 'Honda'], ['hyundai', 'Hyundai'], ['kia', 'Kia'], ['nissan', 'Nissan'], ['ford', 'Ford'], ['tesla', 'Tesla'], ['audi', 'Audi'], ['porsche', 'Porsche'], ['ferrari', 'Ferrari'],
  ['mclaren', 'McLaren'], ['bentley', 'Bentley'], ['maserati', 'Maserati'], ['jeep', 'Jeep'], ['gmc', 'GMC'], ['ram', 'Ram'], ['dodge', 'Dodge'], ['chrysler', 'Chrysler'], ['mazda', 'Mazda'], ['subaru', 'Subaru'],
  ['mitsubishi', 'Mitsubishi'], ['infiniti', 'Infiniti', 'infinity'], ['lexus', 'Lexus'], ['acura', 'Acura'], ['lincoln', 'Lincoln'], ['buick', 'Buick'], ['volvo', 'Volvo'], ['jaguar', 'Jaguar', 'jag'],
  ['genesis', 'Genesis'], ['mini', 'MINI'], ['fiat', 'Fiat'], ['aston martin', 'Aston Martin'], ['alfa romeo', 'Alfa Romeo'], ['polestar', 'Polestar'], ['rivian', 'Rivian'], ['bugatti', 'Bugatti']
];
export type Kind = 'small' | 'sedan' | 'suv' | 'van' | 'pickup' | 'sport' | 'exotic' | 'luxury';
/** Models people ask for: their make and the kind of car, so one we do not have is named and the nearest kind is shown. */
const MODELS: Record<string, [make: string, kind: Kind]> = Object.fromEntries((`corolla toyota small|camry toyota sedan|prius toyota small|yaris toyota small|rav4 toyota suv|highlander toyota suv|4runner toyota suv|sequoia toyota suv|venza toyota suv
|sienna toyota van|tacoma toyota pickup|tundra toyota pickup|supra toyota sport|civic honda small|accord honda sedan|fit honda small|crv honda suv|hrv honda suv|pilot honda suv|passport honda suv|odyssey honda van|ridgeline honda pickup
|elantra hyundai small|sonata hyundai sedan|accent hyundai small|venue hyundai suv|kona hyundai suv|tucson hyundai suv|santa fe hyundai suv|palisade hyundai suv|ioniq hyundai small|forte kia small|rio kia small|soul kia small|k5 kia sedan|stinger kia sport
|seltos kia suv|sportage kia suv|sorento kia suv|telluride kia suv|carnival kia van|sentra nissan small|versa nissan small|altima nissan sedan|maxima nissan sedan|kicks nissan suv|rogue nissan suv|murano nissan suv|pathfinder nissan suv|armada nissan suv
|370z nissan sport|350z nissan sport|gtr nissan sport|jetta volkswagen small|golf volkswagen small|passat volkswagen sedan|beetle volkswagen small|taos volkswagen suv|tiguan volkswagen suv|atlas volkswagen suv|impreza subaru small|legacy subaru sedan|wrx subaru sport
|brz subaru sport|crosstrek subaru suv|forester subaru suv|outback subaru suv|ascent subaru suv|mazda3 mazda small|mx5 mazda sport|cx5 mazda suv|cx9 mazda suv|fusion ford sedan|focus ford small|taurus ford sedan|fiesta ford small|mustang ford sport
|escape ford suv|edge ford suv|explorer ford suv|expedition ford suv|bronco ford suv|f150 ford pickup|maverick ford pickup|ranger ford pickup|transit ford van|malibu chevrolet sedan|cruze chevrolet small|impala chevrolet sedan|spark chevrolet small
|camaro chevrolet sport|corvette chevrolet exotic|trax chevrolet suv|equinox chevrolet suv|blazer chevrolet suv|traverse chevrolet suv|tahoe chevrolet suv|suburban chevrolet suv|silverado chevrolet pickup|sierra gmc pickup|terrain gmc suv|acadia gmc suv|yukon gmc suv
|escalade cadillac suv|navigator lincoln suv|charger dodge sport|challenger dodge sport|durango dodge suv|journey dodge suv|caravan dodge van|pacifica chrysler van|wrangler jeep suv|cherokee jeep suv|compass jeep suv|patriot jeep suv|gladiator jeep pickup
|outlander mitsubishi suv|rvr mitsubishi suv|mirage mitsubishi small|sprinter mercedes_benz van|urus lamborghini suv|huracan lamborghini exotic|aventador lamborghini exotic|cayenne porsche suv|macan porsche suv|taycan porsche exotic|panamera porsche luxury
|boxster porsche sport|cayman porsche sport|bentayga bentley suv|levante maserati suv|ghibli maserati luxury|cullinan rolls_royce suv|phantom rolls_royce luxury|wraith rolls_royce luxury|cybertruck tesla pickup|1500 ram pickup|gla mercedes_benz suv|glb mercedes_benz suv|glc mercedes_benz suv|gle mercedes_benz suv|gls mercedes_benz suv|g class mercedes_benz suv|cla mercedes_benz sedan|a class mercedes_benz sedan|c class mercedes_benz sedan|e class mercedes_benz sedan|s class mercedes_benz luxury|x1 bmw suv|x2 bmw suv|x3 bmw suv|x4 bmw suv|x5 bmw suv|x6 bmw suv|x7 bmw suv|3 series bmw sedan|5 series bmw sedan|7 series bmw luxury|m2 bmw sport|m3 bmw sport|m4 bmw sport|m5 bmw sport|q3 audi suv|q5 audi suv|q7 audi suv|q8 audi suv|a3 audi sedan|a4 audi sedan|a6 audi sedan|r8 audi exotic|range rover land_rover suv|defender land_rover suv|discovery land_rover suv|911 porsche sport|model 3 tesla sedan|model y tesla suv|model s tesla luxury|model x tesla suv`)
  .replace(/\n/g, '').split('|').map((x) => { const p = x.split(' '); return [p.slice(0, -2).join(' '), [p[p.length - 2]!.replace('_', ' '), p[p.length - 1] as Kind]]; }));
/** Model names that are also everyday words: read as a car only next to their make. */
const EVERYDAY = new Set(['fit', 'passport', 'soul', 'edge', 'escape', 'focus', 'pilot', 'journey', 'compass', 'spark', 'transit', 'venue', 'charger', 'ranger', 'legacy', 'ascent', 'accent', 'fusion', 'mirage', 'discovery', 'defender', 'sequoia', 'terrain', 'traverse', 'expedition', 'explorer', 'outback', 'golf', 'rogue', 'patriot', 'atlas', 'kicks', 'pacifica', 'sierra', 'cruze']);
/** The ones "the" is enough for: "the Kicks". */
const THE = new Set(['kicks', 'rogue', 'atlas', 'escape', 'explorer', 'pacifica', 'sierra', 'cruze', 'outback', 'patriot', 'golf', 'defender', 'traverse', 'terrain']);
/** Words that look like a slip of a make or a model and are not one. */
const NOT_A_SLIP = new Set('ford|court|audio|forth|force|forget|forgot|former|found|civil|cover|covers|covered|corner|cancel|person|personal|please|places|plates|pickup|pickups|payment|parent|parents|parking|partner|mention|mercy|monster|message|moment|maximum|minimum|minute|minutes|manager|married|match|macao|maybe|money|months|motor|merch|marcus|maria|tester|texas|tests|toronto|total|totals|tacos|travel|traveler|traveling|transfer|transit|taurus|tires|escalate|escalated|express|exploring|explore|extra|actual|accept|accord|access|accident|address|adults|auto|autos|service|several|seater|seaters|second|seconds|secure|sedan|sedans|senior|sender|sister|sienna|sonata|spring|sprint|sprints|station|storage|student|suburb|suburbs|subject|submit|support|supply|supra|spoke|sport|sports|highland|highlands|higher|hours|house|hondas|horse|hunting|hundred|kitchen|kicks|legal|levels|lexis|license|licence|likely|linked|little|lincoln|longer|loved|native|navigate|navigation|nights|needed|number|numbers|notice|option|options|outside|outlined|outlook|office|offices|online|orders|passes|passed|passport|perfect|perhaps|phone|phones|photo|picking|picked|points|police|policy|portable|porch|possible|postal|prices|priced|pricing|process|proof|proper|provide|public|roads|rental|rentals|renting|return|returns|review|reviews|cameras|camera|camper|camping|careful|carefully|careers|carry|canada|cannot|caravan|cards|cherry|chance|change|changed|charge|charged|charges|check|checks|child|choice|choose|christmas|chosen|cities|classic|clean|cleaner|clear|clients|close|closed|clutch|collect|college|colour|coming|comment|common|company|compact|compare|complete|confirm|contact|contacts|control|cooler|correct|costs|could|counter|country|couple|course|coverage|covering|create|credit|cruise|current|custom|customer|dodgy|driver|drivers|driving|during|bently|better|between|beetle|before|begin|being|below|bench|benefit|black|blazing|board|booking|bookings|border|bought|bring|broken|bronze|brother|budget|building|bunch|button|buying|jacket|january|jumbo|venture|verify|version|vehicle|vehicles|visit|visitor|voucher|yours|young|yukon|ultra|under|until|urgent|taken|taking|talking|thing|think|third|those|today|together|tonight|towing|trailer|training|travels|trucks|trust|trying|tunes|twice|challenge|challenges|challenged|challenging|cadence|sticker|stickers|generic|forever|stricter|stranger|strangers|spinner|escalates|passkit|infinite|yards'.split('|'));

const canonText = (text: string): string => {
  let t = ` ${plain(text).replace(/(?:ca)?\$\s?[\d.,]+k?/g, ' ').replace(/[^a-z0-9]+/g, ' ')} `;
  t = t.replace(/ (?:rav|raav) ?4 /g, ' rav4 ').replace(/ c r ?v /g, ' crv ').replace(/ cr v /g, ' crv ').replace(/ h r ?v | hr v /g, ' hrv ').replace(/ f ?(?:150|1 50) /g, ' f150 ').replace(/ (?:mx ?5|miata) /g, ' mx5 ').replace(/ cx (\d) /g, ' cx$1 ')
    .replace(/ (?:santafe|sante fe|santa fee?) /g, ' santa fe ').replace(/ range ?rovers? | rang rover /g, ' range rover ').replace(/ rangie /g, ' range rover ').replace(/ model ?([3xy]) /g, ' model $1 ')
    .replace(/ (?:g ?wagon|g ?wagen|gwag|g ?wagons) /g, ' g class ').replace(/ ([abcegs]) ?class(?:es)? /g, ' $1 class ').replace(/ ([2-8]) ?series /g, ' $1 series ').replace(/ gt ?r /g, ' gtr ')
    .replace(/ stang /g, ' mustang ').replace(/ (?:vette|vettes) /g, ' corvette ').replace(/ huracon /g, ' huracan ').replace(/ mercedes ?benz /g, ' mercedes ').replace(/ rolls ?royce /g, ' rolls ');
  for (const [canon, , also] of MAKES) if (also) t = t.replace(new RegExp(` (?:${also})(?= )`, 'g'), ` ${canon}`);
  return t.replace(/ mercedes benz(?: mercedes benz)+ /g, ' mercedes benz ');
};
/** The same, with one-letter slips of a make or model corrected ("corrola", "cameron" for Camaro). */
const canonVisitor = (text: string, vocab: string[]): string => canonText(text).replace(/(?<= )[a-z]{5,12}(?= )/g, (w) => {
  if (vocab.includes(w) || NOT_A_SLIP.has(w)) return w;
  if (w.endsWith('s') && vocab.includes(w.slice(0, -1))) return w.slice(0, -1);
  return slipOf(w, vocab) ?? w;
});

interface Read { car: FleetCar; make: string; makeName: string; phrase: string; extra: string[]; year?: string; kind: Kind }
const WEAK = /^(?:[a-z]|[1-8]|santa|range|model|grand|land|amg)$/;
const EXTRA = /^(?=.*[a-z])(?=.*\d)[a-z0-9]{3,}$|^\d{2,3}$|^(?:maybach|stingray|performante|rubicon|velar|autobiography|lwb|esv|carrera|spyder|spider|cabriolet|convertible|cabrio|coupe|evo|sport|turbo|competition|xl|sel|white|black|amg)$/;
/** Extra words that name a car on their own ("the maybach", "a c300"). */
const OWN_WORD = /^(?=.*[a-z])(?=.*\d)(?!v\d+$|4x4$|4matic$|4door$)[a-z0-9]{2,}$|^(?:maybach|stingray|performante|rubicon|velar)$/;
const makeAt = (t: string) => MAKES.find(([m]) => t.startsWith(` ${m} `));
const reads = new WeakMap<object, { cars: Read[]; vocab: string[] }>();
function readFleet(fleet: FleetCar[]) {
  const had = reads.get(fleet);
  if (had) return had;
  const cars = fleet.map((car): Read => {
    const year = car.name.match(/^(\d{4})\s/)?.[1];
    const t = canonText(car.name.replace(/^\d{4}\s+/, ''));
    const known = makeAt(t);
    const first = t.trim().split(' ')[0]!;
    // "Elantra N" with no make in its name
    const lone = !known && MODELS[first];
    const make = known?.[0] ?? (lone ? lone[0] : first);
    const words = (known ? t.slice(known[0].length + 1) : lone ? t : t.slice(first.length + 1)).trim().split(' ').filter(Boolean);
    const two = words.length > 1 && WEAK.test(words[0]!);
    const phrase = words.slice(0, two ? 2 : 1).join(' ');
    const c = car.class.toLowerCase();
    const kind: Kind = MODELS[phrase]?.[1] ?? (/suv/.test(c) ? 'suv' : /van/.test(c) ? 'van' : /pickup|truck/.test(c) ? 'pickup' : /exotic/.test(c) ? 'exotic' : /coupe|convertible/.test(c) ? 'sport' : /luxury/.test(c) ? 'luxury' : /economy/.test(c) ? 'small' : 'sedan');
    return { car, make, makeName: MAKES.find(([m]) => m === make)?.[1] ?? car.name.replace(/^\d{4}\s+/, '').split(/\s+/)[0]!, phrase, extra: words.slice(two ? 2 : 1), kind, ...(year ? { year } : {}) };
  });
  const vocab = [...new Set([...MAKES.flatMap(([m]) => m.split(' ')), ...Object.keys(MODELS).flatMap((m) => m.split(' ')), ...cars.flatMap((c) => [...c.make.split(' '), ...c.phrase.split(' ')])])].filter((w) => /^[a-z]{5,}$/.test(w));
  const r = { cars, vocab };
  reads.set(fleet, r);
  return r;
}

export interface CarsAsked {
  /** Cars of the fleet the message names (every car of that model). */
  cars: FleetCar[];
  /** A make, when no model is named. */
  make?: { canon: string; name: string; have: boolean };
  /** A model or a make we do not have: its name and the kind of car it is. */
  missing?: { name: string; make: string; kind?: Kind };
}
const DATED_YEAR = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+20\d\d\b|\b\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*,?\s+20\d\d\b|\b20\d\d-\d\d-\d\d\b|\b\d{1,2}\/\d{1,2}\/(?:20)?\d\d\b/g;
const NOT_WANTED = /\b(?:do(?:es)?n'?t|do not|not|no)\s+(?:(?:want|wnat|like|need|wanna)\s+)?(?:the\s+|a\s+|an\s+)?[a-z0-9-]+/g;
/** The cars, make or missing model a message names. "I don't want the Corolla, I want the CLA" names the CLA. */
export function carsAsked(fleet: FleetCar[], text: string): CarsAsked {
  const { cars, vocab } = readFleet(fleet);
  const p = plain(text);
  const years = [...p.replace(DATED_YEAR, ' ').matchAll(/\b(?:19|20)\d\d\b/g)].map((m) => m[0]);
  const t = canonVisitor(p.replace(NOT_WANTED, ' '), vocab);
  const has = (w: string) => !!w && t.includes(` ${w} `);
  const makes = MAKES.filter(([m]) => has(m)).map(([m]) => m).concat(cars.map((c) => c.make).filter((m) => !MAKES.some(([k]) => k === m) && m.length > 2 && has(m)));
  const modelNamed = (phrase: string, make: string) => has(phrase) && ((!EVERYDAY.has(phrase) && !/^\d+$/.test(phrase)) || makes.includes(make) || (THE.has(phrase) && has(`the ${phrase}`)) || (/^\d{3}$/.test(phrase) && !new RegExp(` (?:call|dial|called|for|to|under|over|about) ${phrase} | ${phrase} (?:km|kms|a|per|dollars) `).test(t)));
  const hits = cars.map((c) => {
    const model = modelNamed(c.phrase, c.make);
    const own = c.extra.filter((w) => OWN_WORD.test(w) && has(w));
    if (!model && !own.length) return null;
    if (makes.length && !makes.includes(c.make)) return null;
    return { c, score: (model ? 4 : 0) + c.extra.filter((w) => EXTRA.test(w) && has(w)).length * 2 + (c.year && years.includes(c.year) ? 3 : 0) };
  }).filter((x) => x !== null);
  if (hits.length) {
    // the best match of each model named: "Range Rover Sport" is not every Range Rover, "Civic or Corolla" is both
    const best = new Map<string, number>();
    for (const h of hits) { const k = `${h.c.make} ${h.c.phrase}`; best.set(k, Math.max(best.get(k) ?? 0, h.score)); }
    const strong = hits.some((h) => h.score >= 4);
    return { cars: hits.filter((h) => h.score === best.get(`${h.c.make} ${h.c.phrase}`) && (!strong || h.score >= 4)).map((h) => h.c.car) };
  }
  const slug = fleet.filter((c) => c.slug.includes('-') && text.toLowerCase().includes(c.slug));
  if (slug.length) return { cars: slug };
  const model = Object.keys(MODELS).find((m) => modelNamed(m, MODELS[m]![0]) && (!makes.length || makes.includes(MODELS[m]![0])));
  const makeName = (m: string) => MAKES.find(([k]) => k === m)?.[1] ?? cars.find((c) => c.make === m)?.makeName ?? m;
  if (model) {
    const [make, kind] = MODELS[model]!;
    const name = model.length <= 3 || (/^[a-z]*\d/.test(model) && model.length < 5) ? model.toUpperCase() : model.replace(/\b[a-z]/g, (x) => x.toUpperCase());
    return { cars: [], missing: { name: `${makeName(make)} ${name}`, make, kind } };
  }
  const make = makes.find((m) => cars.some((c) => c.make === m)) ?? makes.find((m) => m !== 'mini' && m !== 'ram');
  if (!make) return { cars: [] };
  const have = cars.some((c) => c.make === make);
  return { cars: [], make: { canon: make, name: makeName(make), have }, ...(have ? {} : { missing: { name: makeName(make), make } }) };
}
export const makeOf = (fleet: FleetCar[], car: FleetCar): string => readFleet(fleet).cars.find((c) => c.car.slug === car.slug)?.make ?? '';
export const kindOf = (fleet: FleetCar[], car: FleetCar): Kind | undefined => readFleet(fleet).cars.find((c) => c.car.slug === car.slug)?.kind;
/** A make written the way a car's make is read ("Mercedes-Benz" and "merc" are the same make). */
export const canonMake = (make: string): string => canonText(make).trim();
