import type { Prompt } from './types.ts';
import type { PromptLine } from './group.ts';
import { AREA_SHOWS } from './shows.ts';

// REQ-817 (the co-owner, Dec 6: "the admin portal to-do list is just way too long and it's way too much scrolling"):
// Admin > To do sorts its lines into a few areas, each one a section that folds, with a count of what is Now, Today and
// When you can. The most urgent area is first and open; a filter shows only one urgency. Nothing is hidden for good.

export type Area = 'bookings' | 'chats' | 'money' | 'cars' | 'staff' | 'site' | 'other';
export const AREA_LABEL: Record<Area, string> = {
  bookings: 'Bookings and renters', chats: 'Live chats', money: 'Money', cars: 'Cars and owners', staff: 'Staff', site: 'Website and checks', other: 'Other',
};
const KIND_AREA: Partial<Record<Prompt['kind'], Area>> = {
  requests: 'bookings', changes: 'bookings', documents: 'bookings', chat: 'chats',
  invoice_payment: 'money', invoice_draft: 'money', first_last_paid: 'money',
  insurer: 'cars', insurer_bulk: 'cars', publish: 'cars', plates: 'cars', photos: 'cars', trim: 'cars', specs: 'cars', terms: 'cars', paper: 'cars',
  applications: 'cars', forms: 'cars',
};
// a task's area from its type; the words are the task types app.todo_prompts sends (list_todos, Dec 6)
const TASK_AREA: Array<[RegExp, Area]> = [
  [/self_heal|site_alert|daily_check|crash|promo_calendar|gsc|search_console|backup/, 'site'],
  [/staff|name_change|offboard|onboard|first_day|hire|interview|townhall|shift/, 'staff'],
  [/payout|debit|statement|commission|dispute|refund|money|invoice|retry|first_last|rolling_week|deposit|charge|toll|reimburse/, 'money'],
  [/owner|partner|insurer_confirm|vehicle|car_|listing|photo|maintenance|plate|recruit/, 'cars'],
  [/late_return|pickup|return|booking|offer|request|rental|renter|account_deletion|lead|chat|insur/, 'bookings'],
];

/** The area of one prompt. Pure. */
export function areaOf(p: Pick<Prompt, 'kind' | 'task_type' | 'booking_number'>): Area {
  if (p.kind !== 'task') return KIND_AREA[p.kind] ?? 'other';
  const t = p.task_type ?? '';
  for (const [re, a] of TASK_AREA) if (re.test(t)) return a;
  return p.booking_number ? 'bookings' : 'other';
}

export type When = 1 | 2 | 3;
export interface AreaGroup { area: Area; label: string; lines: PromptLine[]; counts: Record<When, number>; first: When }
const prio = (l: PromptLine): When => ('one' in l ? l.one.priority : l.priority);
const head = (l: PromptLine): Prompt => ('one' in l ? l.one : l.items[0]!);

/** The lines in areas, the most urgent area first (then the one with more Now lines); each area keeps the lines' order. */
export function byArea(lines: PromptLine[]): AreaGroup[] {
  const m = new Map<Area, PromptLine[]>();
  for (const l of lines) { const a = areaOf(head(l)); m.set(a, [...(m.get(a) ?? []), l]); }
  const out: AreaGroup[] = [...m].map(([area, ls]) => {
    const counts: Record<When, number> = { 1: 0, 2: 0, 3: 0 };
    for (const l of ls) counts[prio(l)] += 1;
    return { area, label: AREA_LABEL[area], lines: ls, counts, first: Math.min(...ls.map(prio)) as When };
  });
  return out.sort((a, b) => a.first - b.first || b.counts[a.first] - a.counts[a.first] || b.lines.length - a.lines.length);
}

/** A booking request is never behind "Show N more": a renter waits on each, so requests come first and all of them show. */
export function requestsFirst(lines: PromptLine[]): { lines: PromptLine[]; shows: number } {
  const asks = (l: PromptLine) => head(l).kind === 'requests';
  const first = lines.filter(asks);
  return { lines: [...first, ...lines.filter((l) => !asks(l))], shows: Math.max(AREA_SHOWS, first.length) };
}
/** "3 now, 2 today" for an area's heading; the parts with nothing are left out. */
export function countWords(c: Record<When, number>): string {
  return ([[1, 'now'], [2, 'today'], [3, 'when you can']] as Array<[When, string]>).filter(([k]) => c[k] > 0).map(([k, w]) => `${c[k]} ${w}`).join(', ');
}
