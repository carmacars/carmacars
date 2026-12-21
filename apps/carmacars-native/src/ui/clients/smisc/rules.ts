// Copies of the website's pure rule files this area draws with (the bundler does not read their folders yet; see the
// slice 3 report): games/rules.ts (the game layouts), rewards/game-model.ts, coverage/cards.ts, pulse/model.ts,
// phone/alerts.ts (the channel words) and portal-ui/time.ts (waitWords). Same code, same words. No imports.

// ---------------------------------------------------------------- web/src/features/games/rules.ts (the layouts)
export interface PrizeWord { key: string; short: string; label: string; replay?: boolean; note?: string }

export function wheelSlices(prizes: PrizeWord[], n = 12): PrizeWord[] {
  if (!prizes.length) return [];
  if (prizes.length === 1) return Array.from({ length: n }, () => prizes[0]!);
  const [top, ...rest] = prizes;
  const cycle: PrizeWord[] = [];
  rest.forEach((p, i) => { for (let k = 0; k < Math.max(1, rest.length - i); k++) cycle.push(p); });
  const spread: PrizeWord[] = [];
  const pool = [...cycle];
  while (pool.length) { for (const p of rest) { const j = pool.indexOf(p); if (j >= 0) { spread.push(p); pool.splice(j, 1); } } }
  const out = Array.from({ length: n }, (_, i) => (i % 2 === 0 ? top! : spread[((i - 1) / 2) % spread.length]!));
  const missing = rest.filter((p) => !out.includes(p));
  missing.forEach((p, k) => { out[n - 2 - 2 * k] = p; });
  return out;
}
export function wheelStop(slices: PrizeWord[], key: string, r: () => number, turns = 5, near = true): { index: number; degrees: number } {
  const matches = slices.map((s, i) => (s.key === key ? i : -1)).filter((i) => i >= 0);
  const index = matches.length ? matches[Math.floor(r() * matches.length)]! : 0;
  const size = 360 / slices.length;
  const within = near ? (r() < 0.5 ? 0.08 + r() * 0.1 : 0.82 + r() * 0.1) : 0.15 + r() * 0.7;
  const at = index * size + within * size;
  return { index, degrees: turns * 360 + (360 - at) };
}
export function plinkoSlots(prizes: PrizeWord[], rows = 8): PrizeWord[] {
  const n = rows + 1;
  if (!prizes.length) return [];
  const rarest = [...prizes].reverse();
  const mid = Math.floor(n / 2);
  const out: PrizeWord[] = Array.from({ length: n }, () => prizes[0]!);
  const order = [mid];
  for (let d = 1; order.length < n; d++) { if (mid - d >= 0) order.push(mid - d); if (mid + d < n) order.push(mid + d); }
  rarest.slice(0, n).forEach((p, i) => { out[order[i]!] = p; });
  return out;
}
export function plinkoPath(slots: PrizeWord[], key: string, r: () => number): { slot: number; moves: boolean[] } {
  const rows = slots.length - 1;
  const matches = slots.map((s, i) => (s.key === key ? i : -1)).filter((i) => i >= 0);
  const slot = matches.length ? matches[Math.floor(r() * matches.length)]! : Math.floor(rows / 2);
  let right = slot, left = rows - slot;
  const moves: boolean[] = [];
  for (let i = 0; i < rows; i++) {
    const remaining = rows - i;
    let go: boolean;
    if (right === remaining) go = true;
    else if (left === remaining) go = false;
    else {
      const pos = moves.filter(Boolean).length - i / 2;
      go = pos < 0 ? true : pos > 0 ? false : r() < 0.5;
    }
    moves.push(go);
    if (go) right--; else left--;
  }
  return { slot, moves };
}
export function handValue(cards: number[]): number {
  let total = 0, aces = 0;
  for (const c of cards) { if (c === 1) { aces++; total += 11; } else total += Math.min(c, 10); }
  while (total > 21 && aces) { total -= 10; aces--; }
  return total;
}
export function deck(r: () => number): number[] {
  const d = Array.from({ length: 52 }, (_, i) => (i % 13) + 1);
  for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [d[i], d[j]] = [d[j]!, d[i]!]; }
  return d;
}
export type HandResult = 'blackjack' | 'win' | 'push' | 'lose' | 'bust';
export function settle(player: number[], dealer: number[], draw: () => number): { dealer: number[]; result: HandResult } {
  const p = handValue(player);
  const d = [...dealer];
  if (p > 21) return { dealer: d, result: 'bust' };
  if (p === 21 && player.length === 2) return { dealer: d, result: 'blackjack' };
  while (handValue(d) < 17) d.push(draw());
  const dv = handValue(d);
  return { dealer: d, result: dv > 21 || p > dv ? 'win' : p === dv ? 'push' : 'lose' };
}
export function cupSwaps(r: () => number, count = 7): Array<[number, number]> {
  const pairs: Array<[number, number]> = [[0, 1], [1, 2], [0, 2]];
  const out: Array<[number, number]> = [];
  for (let i = 0; i < count; i++) {
    let p = pairs[Math.floor(r() * 3)]!;
    if (out.length && out[out.length - 1]![0] === p[0] && out[out.length - 1]![1] === p[1]) p = pairs[(pairs.indexOf(p) + 1) % 3]!;
    out.push(p);
  }
  return out;
}
export const shortScale = (short: string) => (short.length <= 4 ? 1 : 4 / short.length);
export type PackCard = { kind: 'art'; title: string; hue: number } | { kind: 'prize' };
const ART = ['City run', 'Highway', 'Airport pickup', 'Road trip', 'Weekend away', 'Night drive', 'Lake drive', 'Downtown'];
export function packCards(r: () => number, count = 5): PackCard[] {
  const pool = [...ART];
  const art: PackCard[] = [];
  for (let i = 0; i < count - 1; i++) {
    const j = Math.floor(r() * pool.length);
    art.push({ kind: 'art', title: pool.splice(j, 1)[0]!, hue: Math.floor(r() * 360) });
  }
  return [...art, { kind: 'prize' }];
}
export const tearProgress = (x0: number, x: number, w: number) => (w <= 0 ? 0 : Math.max(0, Math.min(1, Math.abs(x - x0) / w)));
export const TORN = 0.6;
export function slotStrip(prizes: PrizeWord[], n = 12): PrizeWord[] { return wheelSlices(prizes, n); }
export function slotStops(strip: PrizeWord[], key: string, r: () => number, reels = 3): number[] {
  const at = strip.map((s, i) => (s.key === key ? i : -1)).filter((i) => i >= 0);
  const pick = () => (at.length ? at[Math.floor(r() * at.length)]! : 0);
  return Array.from({ length: reels }, pick);
}
export const dieFace = (r: () => number) => 1 + Math.min(5, Math.floor(r() * 6));
export type CoinSide = 'heads' | 'tails';
export const coinFlip = (r: () => number): CoinSide => (r() < 0.5 ? 'heads' : 'tails');
export const MYSTERY_BOXES = 3;

/** 7343 (REQ-1250): the cookie jar. A jar holds JAR_MIN to JAR_MAX cookies; the player picks one of three guesses, one of
 *  them right. Like the coin and the dice it is for show: whatever the guess, the prize is the one the database drew. */
export const JAR_MIN = 24, JAR_MAX = 96;
export interface JarRound { count: number; choices: number[] }
/** One round: the cookies in the jar and three different guesses (one under, the right count, one over). The wrong
 *  guesses are 12 to 40 percent off the count. */
export function jarRound(r: () => number): JarRound {
  const count = JAR_MIN + Math.min(JAR_MAX - JAR_MIN, Math.floor(r() * (JAR_MAX - JAR_MIN + 1)));
  const off = () => Math.max(6, Math.round(count * (0.12 + r() * 0.28)));
  const lo = Math.max(JAR_MIN - 8, count - off()), hi = count + off();
  return { count, choices: [lo, count, hi] };
}
/** The words after the guess: spot on, within 10 percent, or not quite (every guess still wins the prize). */
export function jarVerdict(guess: number, count: number): 'spot' | 'close' | 'off' {
  if (guess === count) return 'spot';
  return Math.abs(guess - count) <= Math.max(2, count * 0.1) ? 'close' : 'off';
}
/** Where each cookie lies in the jar (x and y in percent of the jar's inside, y 0 at the bottom, a little rotation). The
 *  cookies fill from the bottom in rows, so the pile's height tells the count. */
export function jarCookies(count: number, r: () => number): Array<{ x: number; y: number; turn: number }> {
  const perRow = 9;
  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / perRow), col = i % perRow;
    const shift = row % 2 ? 0.5 : 0;
    return { x: Math.min(94, Math.max(6, ((col + shift + 0.5) / (perRow + 0.5)) * 100 + (r() - 0.5) * 3)), y: row * 8.5 + 3 + (r() - 0.5) * 2, turn: Math.round(r() * 360) };
  });
}
export const PUMP_TARGET = 10000;
export const pumpMoney = (cents: number) => `$${(Math.max(0, cents) / 100).toFixed(2)}`;

// ---------------------------------------------------------------- web/src/features/rewards/game-model.ts
export type GamePortal = 'renter' | 'owner' | 'staff';
export interface GamePrize { key: string; short: string; label: string; points: number; note: string }
export interface GameState { on: boolean; cap: number; played_today: number; left: number; test: boolean; has_account: boolean; balance: number | null; waiting: number; won_total: number;
  prizes: GamePrize[]; recent: Array<{ at: string; game: string; points: number }> }
export interface GamePlay extends GameState { id: string; game: string; prize: GamePrize; credited: boolean }
export function gameLine(s: Pick<GameState, 'on' | 'left' | 'cap'>): string {
  if (!s.on) return 'The games are off for now.';
  if (s.left <= 0) return s.cap === 1 ? 'You played today\'s game. Come back tomorrow for another.' : `You played all ${s.cap} games today. Come back tomorrow.`;
  return s.cap === 1 ? 'One game a day. Every game wins points.' : `${s.left} of ${s.cap} games left today. Every game wins points.`;
}
export function pointsWhere(s: Pick<GameState, 'has_account' | 'waiting' | 'test'>, portal: GamePortal): string {
  if (s.test) return 'A test account plays, but earns no points.';
  if (s.has_account) return 'Your points are on your CarmaCars Rewards account: use them off your next rental charge.';
  return `${s.waiting.toLocaleString('en-CA')} points are saved for you. They move to your Rewards account by themselves when you ${portal === 'renter' ? 'send your first request' : 'rent a car with us (sign in and send a request)'}.`;
}

// ---------------------------------------------------------------- web/src/features/coverage/cards.ts (the list's part)
export type CoverageKind = 'primary' | 'secondary' | 'none' | 'ask';
export interface CardRow {
  id: string; country: 'CA' | 'US'; issuer: string; card: string; coverage: CoverageKind;
  max_msrp_cents: number | null; value_note: string | null; max_days: number | null;
  exclusions: string; conditions: string; car_sharing: string | null; note: string | null;
  guide_url: string | null; source_url: string | null; issuer_checked: boolean; last_checked: string; sort_order: number; is_active: boolean;
}
export const COVERAGE_LABEL: Record<CoverageKind, string> = {
  primary: 'Primary', secondary: 'Secondary', none: 'No rental car coverage', ask: 'Not stated: ask the issuer'
};
export const COVERAGE_HINT: Record<CoverageKind, string> = {
  primary: 'Pays first, before any other insurance you have.',
  secondary: 'Pays only what your other insurance does not.',
  none: 'This card does not include rental car damage coverage.',
  ask: 'What we read does not say whether it pays first.'
};
const dollars = (cents: number) => `$${Math.round(cents / 100).toLocaleString('en-CA')}`;
export function valueLimit(c: Pick<CardRow, 'max_msrp_cents' | 'value_note' | 'coverage'>): string {
  if (c.coverage === 'none') return 'None';
  if (c.max_msrp_cents) return `${dollars(c.max_msrp_cents)} MSRP`;
  return c.value_note ? c.value_note : 'Not stated';
}
export const daysLimit = (c: Pick<CardRow, 'max_days' | 'coverage'>) => (c.coverage === 'none' ? 'None' : c.max_days ? `${c.max_days} days` : 'Not stated');
export function checkedOn(day: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day ?? '');
  if (!m) return '';
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return `${months[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}`;
}
export type ValueFilter = 'any' | '65000' | '85000' | '100000';
export interface CardFilter { q: string; country: 'all' | 'CA' | 'US'; value: ValueFilter; primary: boolean }
export const NO_FILTER: CardFilter = { q: '', country: 'all', value: 'any', primary: false };
export function filterCards(rows: CardRow[], f: CardFilter): CardRow[] {
  const words = f.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const min = f.value === 'any' ? 0 : Number(f.value) * 100;
  return rows.filter((c) => {
    if (f.country !== 'all' && c.country !== f.country) return false;
    if (f.primary && c.coverage !== 'primary') return false;
    if (min && (c.coverage === 'none' || !c.max_msrp_cents || c.max_msrp_cents < min)) return false;
    if (!words.length) return true;
    const hay = `${c.issuer} ${c.card} ${c.exclusions} ${c.note ?? ''} ${c.value_note ?? ''}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

// ---------------------------------------------------------------- web/src/features/pulse/model.ts
export interface PulsePlace { lat: number; lng: number; city: string | null; n: number; live: number }
export type EventKind = 'lead' | 'request' | 'booking';
export interface PulseEvent { kind: EventKind; at: string; city: string | null; lat: number | null; lng: number | null }
export const KIND: Record<EventKind, { label: string; plural: string; colour: string }> = {
  lead: { label: 'New lead', plural: 'Leads', colour: '#fbbf24' },
  request: { label: 'New request', plural: 'Requests', colour: '#a78bfa' },
  booking: { label: 'New booking', plural: 'Bookings', colour: '#34d399' }
};
export function ago(at: string, now: number): string {
  const m = Math.max(0, Math.floor((now - Date.parse(at)) / 60_000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ago`;
}
export interface Pulse {
  orders: Array<{ lat: number; lng: number; city: string | null }>; hq: { lat: number; lng: number } | null;
  requests_today: number; bookings_today: number;
  at: string; live_now: number; today: number; yesterday: number | null; this_week: number; last_week: number | null;
  days: Array<{ day: string; n: number | null }>; weeks: Array<{ week_of: string; n: number | null }>;
  events: PulseEvent[]; places: PulsePlace[]; note: string;
}
export function bars(values: number[]): number[] {
  const max = Math.max(1, ...values);
  return values.map((v) => (v <= 0 ? 0 : Math.max(4, Math.round((v / max) * 100))));
}
export function topLocations(places: PulsePlace[], max = 5): Array<{ city: string; n: number }> {
  const by = new Map<string, number>();
  for (const p of places) if (p.city) by.set(p.city, (by.get(p.city) ?? 0) + p.n);
  return [...by].map(([city, n]) => ({ city, n })).sort((a, b) => b.n - a.n || a.city.localeCompare(b.city)).slice(0, max);
}

// ---------------------------------------------------------------- web/src/features/phone/alerts.ts (the channel words)
export type Channel = 'email' | 'text' | 'both';
export const CHANNELS: Channel[] = ['email', 'text', 'both'];
export const CHANNEL_LABEL: Record<Channel, string> = { email: 'Email', text: 'Text', both: 'Both' };
export const CHANNEL_HINT: Record<Channel, string> = {
  email: 'Everything by email.',
  text: 'Short texts with a link. Signed documents, statements and receipts are still emailed when we have your email.',
  both: 'A text and an email for each update.'
};
export type WhyNot = 'no_verified_phone' | 'opted_out' | 'us_waiting' | 'not_canada' | 'off';
export interface Reach {
  user_id: string | null; chosen: Channel | null; default: Channel; wanted: Channel; channel: Channel;
  email: string | null; phone: string | null; country: string | null; textable: boolean; why_not: WhyNot | null; opted_out_at: string | null;
  our_number?: string | null; quiet_from?: number; quiet_until?: number; quiet?: boolean; enabled?: boolean;
}
export function whyNotWords(why: WhyNot | null | undefined, our?: string | null): string | null {
  switch (why) {
    case 'no_verified_phone': return 'Verify your mobile number to get texts. Until then we email you.';
    case 'opted_out': return `You replied STOP, so texts are off. Text START to ${our ?? 'our number'} to turn them back on. Until then we email you.`;
    case 'us_waiting': return 'Texts to US numbers are not available yet. We email you for now.';
    case 'not_canada': return 'We text Canadian and US mobile numbers only. We email you.';
    case 'off': return 'Texts are not available right now. We email you.';
    default: return null;
  }
}
export function nowWords(r: Pick<Reach, 'channel' | 'wanted' | 'email'>): string {
  if (r.channel === 'text') return r.wanted === 'email' ? 'You have no email on file, so we text you.' : 'We text you. Documents are still emailed when you add an email.';
  if (r.channel === 'both') return 'We text and email you.';
  return 'We email you.';
}
const hour = (h: number) => (h === 0 ? 'midnight' : h === 12 ? 'noon' : h < 12 ? `${h} am` : `${h - 12} pm`);
export const quietWords = (from = 21, until = 8) => `No texts from ${hour(from)} to ${hour(until)} unless it is urgent; they wait until ${hour(until)}.`;

// ---------------------------------------------------------------- web/src/components/portal-ui/time.ts
export function waitWords(minutes: number): string {
  const m = Math.max(1, Math.floor(minutes));
  if (m >= 2880) return `${Math.floor(m / 1440)} days`;
  if (m >= 1440) return '1 day';
  if (m >= 60) return `${Math.floor(m / 60)} h`;
  return `${m} min`;
}
