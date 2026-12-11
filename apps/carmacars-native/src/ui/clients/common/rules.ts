// Pure rules the common counterparts need, copied from the website's own pure files (each names its source). Copies
// because those files sit outside the folders the bundler reads (metro.config.js); keep them in step with the source.

// The words behind each "i" (web/src/features/info/text.ts): read straight from the site. The integrator adds 'info' to
// metro.config.js watchFolders (or moves this line to src/shared.ts).
export { infoText } from '../../../../../../web/src/features/info/text.ts';

// ---------------------------------------------------------------- dates (web/src/lib/dates.ts)
const TZ = 'America/Toronto';
export function torontoToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
function torontoMinutesNow(now = new Date()): number {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  return Number(p.find((x) => x.type === 'hour')?.value) * 60 + Number(p.find((x) => x.type === 'minute')?.value);
}
function torontoInstant(iso: string, time: string): string {
  const guess = new Date(`${iso}T${time}:00Z`);
  const offsetMin = (d: Date) => {
    const p = new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'longOffset' }).formatToParts(d).find((x) => x.type === 'timeZoneName')?.value ?? 'GMT-05:00';
    const m = p.match(/GMT([+-])(\d{2}):?(\d{2})?/);
    return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0)) : -300;
  };
  let off = offsetMin(guess);
  off = offsetMin(new Date(guess.getTime() - off * 60000));
  const sign = off < 0 ? '-' : '+'; const a = Math.abs(off);
  return `${iso}T${time}:00${sign}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
}
/** A date and time box's value ("YYYY-MM-DDTHH:MM") for an instant, in Toronto wall-clock time. */
export function torontoInputOf(instant: string | Date): string {
  const d = typeof instant === 'string' ? new Date(instant) : instant;
  if (Number.isNaN(d.getTime())) return '';
  const date = torontoToday(d), minutes = torontoMinutesNow(d);
  return `${date}T${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}
/** The instant (ISO, UTC) of a date and time box's value read as Toronto time; null when it is not a date and time. */
export function instantOfTorontoInput(v: unknown): string | null {
  const m = typeof v === 'string' ? v.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/) : null;
  if (!m) return null;
  const d = new Date(torontoInstant(m[1]!, m[2]!));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

// ---------------------------------------------------------------- the success word (web/src/portable/motion/feedback.ts)
const VERBS: Array<[RegExp, string]> = [
  [/^(save|keep)\b/i, 'Saved'],
  [/^(send|resend|email|text|share|invite|notify|reply)\b/i, 'Sent'],
  [/^sign\b(?!\s*(in|up|out)\b)/i, 'Signed'],
  [/^(pay|charge)\b/i, 'Paid'],
  [/^approve\b/i, 'Approved'],
  [/^(accept|agree)\b/i, 'Accepted'],
  [/^(add|attach|upload|record|log)\b/i, 'Added'],
  [/^(update|change|edit|set|rename|move|assign|reassign)\b/i, 'Updated'],
  [/^(create|issue|open a|make)\b/i, 'Created'],
  [/^copy\b/i, 'Copied'],
  [/^(book|reserve)\b/i, 'Booked'],
  [/^(confirm|verify)\b/i, 'Confirmed'],
  [/^(request|submit|apply)\b/i, 'Sent'],
  [/^(publish|list)\b/i, 'Published'],
  [/^(release|refund|return|pay out)\b/i, 'Done'],
  [/^(remove|delete|archive|dismiss|put aside|cancel the|void|withdraw|end)\b/i, 'Done'],
  [/^(mark|complete|finish|close|resolve|clear|claim|match)\b/i, 'Done']
];
export function doneWord(label: string | null | undefined): string | null {
  const s = (label ?? '').replace(/\s+/g, ' ').trim();
  if (!s || s.length > 60) return null;
  if (/^(menu|close|open|more)$/i.test(s)) return null;
  if (/^(next|back|continue|search|find|filter|show|hide|view|see|go|check|try|start|load|more|cancel|close this|sign (in|up|out)|log ?(in|out))\b/i.test(s)) return null;
  for (const [re, word] of VERBS) if (re.test(s)) return word;
  return null;
}

// ---------------------------------------------------------------- sort (web/src/lib/sort.ts)
export type SortKey = 'newest' | 'oldest' | 'active' | 'az';
const SORT_KEYS: readonly SortKey[] = ['newest', 'oldest', 'active', 'az'];
export const SORT_LABEL: Record<SortKey, string> = { newest: 'Newest first', oldest: 'Oldest first', active: 'Recently active', az: 'A to Z' };
export function parseSort(v: string | null | undefined): SortKey | null {
  return SORT_KEYS.includes(v as SortKey) ? (v as SortKey) : null;
}
export interface SortValues { c: number | null; a: number | null; n: string | null }
export function sortItems<T>(items: readonly T[], sort: SortKey | null, get: (x: T) => SortValues): T[] {
  if (!sort) return [...items];
  const idx = new Map(items.map((x, i) => [x, i] as const));
  const cmp = (a: T, b: T): number => {
    if (sort === 'az') {
      const x = get(a).n, y = get(b).n;
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
      return x.localeCompare(y, 'en', { numeric: true, sensitivity: 'base' });
    }
    const k = sort === 'active' ? 'a' : 'c';
    const x = get(a)[k], y = get(b)[k];
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return sort === 'oldest' ? x - y : y - x;
  };
  return [...items].sort((a, b) => cmp(a, b) || (idx.get(a)! - idx.get(b)!));
}

// ---------------------------------------------------------------- quick ranges (web/src/lib/nav/range.ts)
export const QUICK_RANGES = [{ key: 'today', label: 'Today', days: 1 }, { key: '7', label: '7 days', days: 7 }, { key: '30', label: '30 days', days: 30 }, { key: '90', label: '90 days', days: 90 }] as const;
type QuickKey = (typeof QUICK_RANGES)[number]['key'] | 'custom';
const DAY = /^\d{4}-\d{2}-\d{2}$/;
function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function rangeFor(days: number, today: string): { from: string; to: string } {
  return { from: addDays(today, -(Math.max(1, days) - 1)), to: today };
}
export function activeRange(from: string | null | undefined, to: string | null | undefined, today: string): QuickKey | null {
  const f = from && DAY.test(from) ? from : null, t = to && DAY.test(to) ? to : null;
  if (!f && !t) return null;
  for (const r of QUICK_RANGES) { const x = rangeFor(r.days, today); if (f === x.from && (t ?? today) === x.to) return r.key; }
  return 'custom';
}
export function rangeHref(base: string, keep: Record<string, string | undefined>, range: { from: string; to: string }, keys: { from: string; to: string } = { from: 'from', to: 'to' }): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(keep)) if (v && k !== keys.from && k !== keys.to && k !== 'cursor') q.set(k, v);
  q.set(keys.from, range.from); q.set(keys.to, range.to);
  return `${base}?${q}`;
}

// ---------------------------------------------------------------- waits and countdowns
/** web/src/components/portal-ui/time.ts waitWords */
export function waitWords(minutes: number): string {
  const m = Math.max(1, Math.floor(minutes));
  if (m >= 2880) return `${Math.floor(m / 1440)} days`;
  if (m >= 1440) return '1 day';
  if (m >= 60) return `${Math.floor(m / 60)} h`;
  return `${m} min`;
}
/** web/src/features/bookings-now/model.ts span */
export function span(ms: number): string {
  const m = Math.floor(Math.abs(ms) / 60_000);
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  return d >= 2 ? `${d}d${h ? ` ${h}h` : ''}` : d === 1 ? `1d ${h}h` : h ? `${h}h ${String(mm).padStart(2, '0')}m` : `${mm}m`;
}

// ---------------------------------------------------------------- remembered filters (web/src/features/list-filters/model.ts)
export const RESET = 'reset';
export function afterReset(saved: Record<string, string> | null, name: string): Record<string, string> | null {
  if (!saved) return null;
  const rest = { ...saved };
  delete rest[name];
  return Object.keys(rest).length ? rest : null;
}

// ---------------------------------------------------------------- phone (web/src/features/phone/quo-links.ts, my-number.ts)
export const QUO_WEB = 'https://my.quo.com/inbox/';
export function e164(phone: string | null | undefined): string | null {
  const raw = (phone ?? '').trim();
  const d = raw.replace(/\D/g, '');
  if (d.length === 10 && /^[2-9]/.test(d)) return `+1${d}`;
  if (d.length === 11 && d.startsWith('1')) return `+${d}`;
  if (raw.startsWith('+') && d.length >= 8 && d.length <= 15) return `+${d}`;
  return null;
}
export function prettyNumber(n: string): string {
  const m = n.match(/^\+1(\d{3})(\d{3})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : n;
}
export function quoDial(n: string, from?: string | null): string {
  const q = new URLSearchParams({ number: n });
  if (from) q.set('from', from);
  return `openphone://dial?${q.toString()}`;
}
export function quoMessage(n: string, from?: string | null, text?: string): string {
  const q = new URLSearchParams({ number: n });
  if (from) q.set('from', from);
  if (text) q.set('text', text);
  return `openphone://message?${q.toString()}`;
}
const MY_NUMBER_HELP = 'Enter your Canadian or US mobile number, 10 digits, for example (647) 555-0123';
export type MyNumberCheck = { ok: true; e164: string; display: string } | { ok: false; message: string };
export function checkMyNumber(raw: string | null | undefined): MyNumberCheck {
  const s = (raw ?? '').trim();
  if (!s) return { ok: false, message: 'Enter your mobile number.' };
  if (/[^\d\s()+.\-]/.test(s)) return { ok: false, message: `${MY_NUMBER_HELP}.` };
  let d = s.replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1);
  else if (s.startsWith('+') && !s.startsWith('+1')) return { ok: false, message: `Only Canadian and US mobiles can be called first. ${MY_NUMBER_HELP}.` };
  if (d.length !== 10) return { ok: false, message: `${MY_NUMBER_HELP}.` };
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(d) || /^\d11/.test(d)) return { ok: false, message: `That is not a valid number. ${MY_NUMBER_HELP}.` };
  return { ok: true, e164: `+1${d}`, display: `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` };
}
export type CallAnswer = { ok?: boolean; need_phone?: boolean; message?: string; calling?: string; fallback?: string | null; error?: string };
export type CallView = { kind: 'ringing'; calling?: string } | { kind: 'ask_number'; message: string } | { kind: 'problem'; message: string };
export function callView(a: CallAnswer | null | undefined, masked: boolean): CallView {
  if (a?.ok) return { kind: 'ringing', calling: a.calling };
  if (a?.need_phone) return { kind: 'ask_number', message: a.message || 'Add your mobile number first: the call rings your phone, then connects the customer.' };
  const m = (a?.message || a?.error || '').trim() || 'The call did not start. Try again in a moment.';
  if (masked && a?.fallback === 'quo') return { kind: 'problem', message: `${m} The number is hidden for Sales: ask customer service or an Admin to call, and tell an Admin that calling from the site needs fixing.` };
  return { kind: 'problem', message: m };
}
/** web/src/features/phone/QuoButtons.tsx sendProblem: a busy server's raw answer is never shown */
const SLOW_SEND = 'The server was too slow to confirm the text. It was not sent twice: press Send again and we check first.';
export function sendProblem(status: number, error: string | undefined): string {
  if (error && !/^error code:|^<!doctype|^<html|gave up|statement timeout|did not answer in time/i.test(error.trim())) return error;
  if (status === 0 || status === 408 || status === 429 || status >= 500 || (error && /error code: 5|gave up|timeout|did not answer/i.test(error))) return SLOW_SEND;
  return error || 'Something went wrong';
}

// ---------------------------------------------------------------- the address of the page
/** The path and the query of a site address ("/admin/x?sort=az"). */
export function splitPath(href: string): { path: string; q: URLSearchParams } {
  const [path = '', query = ''] = href.split('#')[0]!.split('?');
  return { path, q: new URLSearchParams(query) };
}
export const withQuery = (path: string, q: URLSearchParams) => (q.toString() ? `${path}?${q}` : path);
