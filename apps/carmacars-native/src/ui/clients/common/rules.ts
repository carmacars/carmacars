// The rules the common screens need, read from the website's own files. What stays here differs from the website's.
import { torontoToday, torontoMinutesNow } from '../../../../../../web/src/lib/dates.ts';
export { instantOfTorontoInput } from '../../../../../../web/src/lib/dates.ts';
export { torontoToday };
export { doneWord } from '../../../../../../web/src/portable/motion/feedback.ts';
export { type SortKey, SORT_LABEL, parseSort, type SortValues, sortItems } from '../../../../../../web/src/lib/sort.ts';
export { QUICK_RANGES, rangeFor, activeRange, rangeHref } from '../../../../../../web/src/lib/nav/range.ts';
export { waitWords } from '../../../../../../web/src/components/portal-ui/time.ts';
export { RESET, afterReset } from '../../../../../../web/src/features/list-filters/model.ts';
import { e164 } from '../../../../../../web/src/features/phone/quo-links.ts';
export { QUO_WEB, prettyNumber, quoDial, quoMessage } from '../../../../../../web/src/features/phone/quo-links.ts';
export { e164 };
export { type CallAnswer, type CallView, callView } from '../../../../../../web/src/features/phone/my-number.ts';

// The words behind each "i" (web/src/features/info/text.ts): read straight from the site. The integrator adds 'info' to
// metro.config.js watchFolders (or moves this line to src/shared.ts).
export { infoText } from '../../../../../../web/src/features/info/text.ts';

// ---------------------------------------------------------------- dates (web/src/lib/dates.ts)
/** A date and time box's value ("YYYY-MM-DDTHH:MM") for an instant, in Toronto wall-clock time. */
export function torontoInputOf(instant: string | Date): string {
  const d = typeof instant === 'string' ? new Date(instant) : instant;
  if (Number.isNaN(d.getTime())) return '';
  const date = torontoToday(d), minutes = torontoMinutesNow(d);
  return `${date}T${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

// ---------------------------------------------------------------- waits and countdowns
/** web/src/features/bookings-now/model.ts span */
export function span(ms: number): string {
  const m = Math.floor(Math.abs(ms) / 60_000);
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  return d >= 2 ? `${d}d${h ? ` ${h}h` : ''}` : d === 1 ? `1d ${h}h` : h ? `${h}h ${String(mm).padStart(2, '0')}m` : `${mm}m`;
}

// ---------------------------------------------------------------- phone (web/src/features/phone/quo-links.ts, my-number.ts)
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
