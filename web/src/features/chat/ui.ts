// REQ-1429: what the chat draws under an answer of the assistant: car cards, car type buttons and a date picker. Plain
// code, read from the planner's own words, so every branch of rules.ts gets the right controls. The text stays complete
// without them (transcripts, staff screens, texts and emails). Pure: the website and the app read the types and words.
export interface ShownCar { slug: string; total_cents?: number; days?: number; deposit_cents?: number }
/** A card as it is kept in the message: the server adds what the page shows of the car. */
export interface ChatCard extends ShownCar { name: string; code?: string | null; photo?: string | null; daily_cents: number; seats?: number | null; cls?: string }
export interface ChatUi { cars?: ShownCar[]; ask?: Array<'dates' | 'type'>; types?: string[] }
export interface ChatUiShown extends Omit<ChatUi, 'cars'> { cars?: ChatCard[] }

const DATES = /pickup and return dates|what day will you bring|what day would you like to pick|give me a return date|other dates/i;
const TYPE = /which car|how many seats|what size|car and dates|which one\?/i;

export function uiFor(reply: string, cars?: ShownCar[]): ChatUi | undefined {
  const ask: NonNullable<ChatUi['ask']> = [...(TYPE.test(reply) && !cars?.length ? ['type' as const] : []), ...(DATES.test(reply) ? ['dates' as const] : [])];
  return cars?.length || ask.length ? { ...(cars?.length ? { cars } : {}), ...(ask.length ? { ask } : {}) } : undefined;
}

/** The car type buttons, only the types we have a car of. */
export function typesOf(fleet: Array<{ class: string; name: string; seats: number; fuel: string; taking_requests?: boolean; sample?: boolean }>): string[] {
  const open = fleet.filter((c) => c.taking_requests !== false && !c.sample);
  const has = (re: RegExp) => open.some((c) => re.test(`${c.class} ${c.name}`.toLowerCase()));
  return ([['SUV', has(/suv/)], ['Sedan', has(/sedan/)], ['Economy', has(/economy/)], ['7 seats', open.some((c) => c.seats >= 7)], ['Minivan', has(/minivan|\bvan\b/)],
    ['Truck', has(/truck|pickup/)], ['Luxury', has(/luxury/)], ['Convertible', has(/convertible|cabrio|spyder|spider/)], ['Electric', open.some((c) => c.fuel === 'electric')]] as Array<[string, boolean]>)
    .filter(([, on]) => on).map(([label]) => label);
}

/** What a tap says for the visitor: words the planner (rules.ts) reads like typed ones. */
export const typeAsk = (t: string) => (t === '7 seats' ? 'I need 7 seats' : t === 'Electric' ? 'I am looking for an electric car' : `I am looking for ${/^(SUV$|[aeiou])/i.test(t) ? 'an' : 'a'} ${t === 'SUV' ? t : t.toLowerCase()}${t === 'Economy' || t === 'Luxury' ? ' car' : ''}`);
export const bookAsk = (c: Pick<ChatCard, 'name' | 'code'>) => `I want to book the ${c.name}${c.code ? `, car code ${c.code}` : ''}`;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// with the year: a date a year ahead must not be read as this year's
const day = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}, ${iso.slice(0, 4)}`;
export const datesAsk = (from: string, to: string) => `From ${day(from)} to ${day(to)}`;

/** The text without its list of cars: the cards under it say the same. */
export function withoutCarLines(body: string, ui?: ChatUiShown): string {
  if (!ui?.cars?.length) return body;
  const lines = body.split('\n');
  // the line that announced the list ends as a sentence; a bare "We have:" goes with its list
  // "and 36 more" is not a card: it stays, as a sentence
  return lines.flatMap((l, i) => (/^\u2022 and \d+ more$/.test(l) ? [`${l.slice(2).replace(/^a/, 'A')} cars.`] : l.startsWith('\u2022 ') ? [] : lines[i + 1]?.startsWith('\u2022 ') ? (l.trim() === 'We have:' ? [] : [l.replace(/:\s*$/, '.')]) : [l]))
    .join('\n').replace(/\n{2,}/g, '\n').trim();
}

export const CARD = {
  like: 'I like it', liked: 'Liked', pass: 'Not for me', passed: 'Hidden. We will not suggest it again.', undo: 'Undo', book: 'Book this', view: 'View',
  perDay: 'a day', total: 'total with HST', deposit: 'Deposit', dates: 'Check these dates', from: 'Pickup', to: 'Return', types: 'Pick a car type', find: 'Find me a car'
} as const;
/** The price line of a card. */
export const cardPrice = (c: ChatCard) => {
  const m = (n: number) => `$${(n / 100).toLocaleString('en-CA', { minimumFractionDigits: n % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
  return { price: m(c.total_cents ?? c.daily_cents), unit: c.total_cents ? `${CARD.total}${c.days ? `, ${c.days} ${c.days === 1 ? 'day' : 'days'}` : ''}` : CARD.perDay,
    deposit: c.deposit_cents !== undefined ? `${CARD.deposit} ${m(c.deposit_cents)}` : null };
};

/** What staff read of a visitor's taps: the type and the dates they asked for. */
export const wantsWords = (w: { class?: string; seats?: number; from?: string; to?: string }) => [w.class === 'suv' ? 'SUV' : w.class && w.class.charAt(0).toUpperCase() + w.class.slice(1), w.seats ? `${w.seats} seats` : '', w.from ? `from ${w.from}${w.to ? ` to ${w.to}` : ''}` : ''].filter(Boolean).join(', ');
