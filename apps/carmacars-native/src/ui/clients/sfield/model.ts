// The field portal's pure rules, copied from the website because those files import other modules (shared.ts reads only
// files with no imports): web/src/features/field-portal/model.ts (cards, money, SIN, words) and
// web/src/features/field-portal/shift-picker.ts (the availability grid; it has no imports and could move to shared.ts).
// Keep both copies the same.

export type CardType = 'job' | 'prep' | 'clean' | 'service' | 'photos';
export interface Addon { id: string; name: string; quantity: number; note: string | null; ticked: boolean; ticked_at: string | null; ticked_by: string | null }
export interface Card {
  type: CardType; key: string; must: boolean; done: boolean;
  id?: string; kind?: string; leg?: 'pickup' | 'return' | null; status?: string; at?: string; place?: string | null; instructions?: string | null;
  vehicle: { id: string; name: string; plate: string | null };
  booking?: { id: string; number: string; status: string; renter: string | null; mobile: string | null } | null;
  addons?: Addon[]; addons_open?: number; clean?: { moment: string; done: boolean } | null; blockers?: Array<{ code: string; label: string }>;
  items?: Array<{ code: string; label: string; done: boolean; at: string | null; note: string | null }>; note?: string | null;
  last?: string | null; days?: number | null; why?: string | null; update?: { status: string; note: string | null; at: string; by: string | null } | null; missing?: string[];
}
export interface Today {
  day: string; on_shift: boolean; shift: { id: string; starts_at: string; ends_at: string; note: string | null } | null;
  clock: { id: string; started_at: string } | null; cards: Card[]; counts: { must: number; done: number };
}
export interface OpenMust { key: string; label: string }

const JOB_WORDS: Record<string, string> = {
  handover: 'Pickup', delivery: 'Delivery to the renter', return_check_in: 'Return', pickup_from_renter: 'Collection from the renter', detail: 'Cleaning',
  photo_shoot: 'Listing photos', tracker_install: 'Tracker install', tracker_removal: 'Tracker removal', registry_run: 'Registry run', recovery: 'Recovery', other: 'Job'
};
export function cardTitle(c: Pick<Card, 'type' | 'kind'>): string {
  if (c.type === 'job') return JOB_WORDS[c.kind ?? ''] ?? 'Job';
  return { prep: 'Onboarding prep', clean: 'Clean this car', service: 'Needs service', photos: 'Listing photos (spare time)' }[c.type as Exclude<CardType, 'job'>];
}
export function nextStep(c: Card): { label: string; what: 'open' | 'clean' | 'addons' | 'prep' | 'update' | 'photos' | 'done' } {
  if (c.done) return { label: 'Done', what: 'done' };
  if (c.type === 'clean') return { label: 'Check it clean', what: 'clean' };
  if (c.type === 'service') return { label: 'Give an update', what: 'update' };
  if (c.type === 'photos') return { label: 'Take the photos', what: 'photos' };
  if (c.type === 'prep') return { label: 'Open the prep', what: 'prep' };
  if (c.status === 'done' && c.clean && !c.clean.done) return { label: 'Check it clean', what: 'clean' };
  if (c.status === 'done' && (c.addons_open ?? 0) > 0) return { label: `Prepare the add-ons (${c.addons_open} to tick)`, what: 'addons' };
  return { label: c.leg === 'pickup' ? 'Start the pickup' : c.leg === 'return' ? 'Start the return' : 'Open the job', what: 'open' };
}
export function cardSteps(c: Card): Array<{ label: string; done: boolean }> {
  if (c.type === 'prep') return (c.items ?? []).map((i) => ({ label: i.label, done: i.done }));
  if (c.type !== 'job') return [];
  const s: Array<{ label: string; done: boolean }> = [];
  if (c.leg === 'pickup') {
    if (c.clean) s.push({ label: 'Clean check (tick and photo)', done: c.clean.done });
    if ((c.addons?.length ?? 0) > 0) s.push({ label: `Prepare the add-ons (${(c.addons ?? []).filter((a) => a.ticked).length} of ${c.addons!.length})`, done: (c.addons_open ?? 0) === 0 });
    s.push({ label: 'Pickup photos and handover', done: c.status === 'done' });
  } else if (c.leg === 'return') {
    s.push({ label: 'Return check-out: photos and readings', done: c.status === 'done' });
    if (c.clean) s.push({ label: 'Post-trip cleaning: clean check', done: c.clean.done });
  } else s.push({ label: cardTitle(c), done: c.status === 'done' });
  return s;
}
export function validSin(v: string): boolean {
  const d = v.replace(/[\s-]/g, '');
  if (!/^\d{9}$/.test(d) || /^0+$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) { let n = Number(d[i]); if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9; } sum += n; }
  return sum % 10 === 0;
}
export function toCents(s: string): number | null {
  const t = s.replace(/[$,\s]/g, '');
  if (!t) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}
const TZ = 'America/Toronto';
/** "9:05 AM" in Toronto (the site's own words, not Intl's "a.m."). */
export const clockText = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]));
  const h = Number(p.hour) % 24;
  return `${((h + 11) % 12) + 1}:${p.minute} ${h < 12 ? 'AM' : 'PM'}`;
};
export function elapsedClock(startedAt: string, now: number): string {
  const m = Math.floor(Math.max(0, now - new Date(startedAt).getTime()) / 60_000);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}
export const SPEND_KINDS: Array<[string, string]> = [['gas', 'Gas'], ['wash', 'Car wash or cleaning'], ['parts', 'Parts or supplies'], ['parking', 'Parking or transit'], ['other', 'Something else']];
export const CAR_UPDATES: Array<[string, string]> = [['taken_in', 'Taken in for service'], ['at_shop', 'Left at the shop'], ['waiting_parts', 'Waiting for parts'], ['sorted', 'Sorted, back on the road'], ['note', 'Just a note']];

// ---------------------------------------------------------------- the availability grid (shift-picker.ts)
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
export const WEEKDAYS_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export const PARTS = [
  { key: 'am', label: 'Morning', short: 'AM', hours: '6 AM to 12 PM' },
  { key: 'pm', label: 'Afternoon', short: 'PM', hours: '12 to 5 PM' },
  { key: 'eve', label: 'Evening', short: 'Eve', hours: '5 to 11 PM' }
] as const;
export type PartKey = typeof PARTS[number]['key'];
export const cell = (dow: number, part: PartKey) => `${dow}:${part}`;
const ALL_CELLS: string[] = [1, 2, 3, 4, 5, 6, 7].flatMap((d) => PARTS.map((p) => cell(d, p.key)));
export interface Availability { slots: string[]; note: string | null }
export function toggleCell(slots: string[], c: string): string[] {
  const on = new Set(slots);
  if (on.has(c)) on.delete(c); else on.add(c);
  return ALL_CELLS.filter((x) => on.has(x));
}
export function toggleMany(slots: string[], cells: string[]): string[] {
  const on = new Set(slots);
  const all = cells.every((x) => on.has(x));
  for (const x of cells) { if (all) on.delete(x); else on.add(x); }
  return ALL_CELLS.filter((x) => on.has(x));
}
export const dayCells = (dow: number) => PARTS.map((p) => cell(dow, p.key));
export const partCells = (part: PartKey) => [1, 2, 3, 4, 5, 6, 7].map((d) => cell(d, part));
function dayRange(days: number[]): string {
  if (days.length === 7) return 'Every day';
  if (days.length >= 3 && days.every((d, i) => i === 0 || d === days[i - 1]! + 1)) return `${WEEKDAYS_SHORT[days[0]! - 1]} to ${WEEKDAYS_SHORT[days[days.length - 1]! - 1]}`;
  return days.map((d) => WEEKDAYS_SHORT[d - 1]).join(', ');
}
export function availabilityWords(slots: string[] | null | undefined): string {
  if (!slots?.length) return 'Not given';
  if (slots.length === ALL_CELLS.length) return 'Any time';
  const on = new Set(slots);
  const parts: string[] = [];
  const byDay = [1, 2, 3, 4, 5, 6, 7].map((d) => PARTS.filter((p) => on.has(cell(d, p.key))).map((p) => p.key).join('+'));
  const groups = new Map<string, number[]>();
  byDay.forEach((k, i) => { if (k) groups.set(k, [...(groups.get(k) ?? []), i + 1]); });
  for (const [k, days] of groups) {
    const when = k === 'am+pm+eve' ? 'all day' : k.split('+').map((x) => PARTS.find((p) => p.key === x)!.label.toLowerCase()).join(' and ');
    parts.push(`${dayRange(days)} ${when}`);
  }
  return parts.join('; ');
}

// web/src/features/field-portal/model.ts: the field portal's tabs
export interface Tab { href: string; label: string; icon: 'today' | 'shifts' | 'pay' | 'training' | 'sales' }
export function fieldTabs(opts: { salesOptIn?: boolean }): Tab[] {
  const t: Tab[] = [
    { href: '/staff/field', label: 'Today', icon: 'today' },
    { href: '/staff/field/shifts', label: 'My shifts', icon: 'shifts' },
    { href: '/staff/field/pay', label: 'My pay', icon: 'pay' },
    { href: '/staff/field/training', label: 'Training', icon: 'training' }
  ];
  if (opts.salesOptIn) t.push({ href: '/staff/field/sales', label: 'Sales', icon: 'sales' });
  return t;
}
/** The tab a path belongs to (a job card is Today's; the old addresses redirect). */
export function activeTab(path: string): Tab['icon'] {
  if (/^\/staff\/field\/shifts/.test(path)) return 'shifts';
  if (/^\/staff\/field\/(pay|hours)/.test(path)) return 'pay';
  if (/^\/staff\/field\/(training|guide)/.test(path)) return 'training';
  if (/^\/staff\/field\/(sales|rentals|referrals)/.test(path)) return 'sales';
  return 'today';
}
