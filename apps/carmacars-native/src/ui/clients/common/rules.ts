// The rules the common screens need, read from the website's own files. What stays here differs from the website's.
import { torontoToday, torontoMinutesNow } from '../../../../../../web/src/lib/dates.ts';
export { instantOfTorontoInput } from '../../../../../../web/src/lib/dates.ts';
export { torontoToday };
export { doneWord } from '../../../../../../web/src/portable/motion/feedback.ts';
export { newestFirst, resolveSort, sortItems, SORT_LABEL, withSort, type SavedSorts, type SortKey, type SortValues } from '../../../../../../web/src/lib/sort.ts';
export { QUICK_RANGES, rangeFor, activeRange, rangeHref } from '../../../../../../web/src/lib/nav/range.ts';
export { waitWords } from '../../../../../../web/src/components/portal-ui/time.ts';
export { RESET, afterReset } from '../../../../../../web/src/features/list-filters/model.ts';
import { e164 } from '../../../../../../web/src/features/phone/quo-links.ts';
export { type MyNumberCheck, checkMyNumber } from '../../../../../../web/src/features/phone/my-number.ts';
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
