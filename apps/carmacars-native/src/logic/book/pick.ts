// The date picker's choice, as the website's calendar makes it (web/src/features/calendar/Calendar.tsx): the first tap is
// the pickup, the second the return; a taken day, a stretch across another booking or one past the longest rental is
// refused with a sentence. The server marks the days (book.car and book.wizard `days`). No imports but the date words.
import { diffDays, shortDate, addDays } from './dates.ts';

export interface DayInfo { full?: boolean; freeFrom?: number; freeUntil?: number; text?: string }
export type Pick = { from: string; to: string; say: string; bad: boolean };

export function pickDay(iso: string, sel: { from: string; to: string }, o: { min: string; maxDays: number; days: Record<string, DayInfo> }): Pick {
  const keep = (say: string): Pick => ({ ...sel, say, bad: true });
  const part = (d: string) => { const x = o.days[d]; return x && !x.full ? x : null; };
  if (iso < o.min) return keep('That date has passed.');
  if (o.days[iso]?.full) return keep(`${shortDate(iso)} is not available for this car.`);
  if (!sel.from || sel.to || iso < sel.from) {
    const pp = part(iso);
    return { from: iso, to: '', say: `Pickup ${shortDate(iso)}${pp?.text ? ', ' + pp.text : ''}. Now pick a return date.`, bad: false };
  }
  const x = part(sel.from); const y = part(iso);
  let crosses = (!!x && x.freeUntil != null) || (!!y && y.freeFrom != null);
  for (let d = addDays(sel.from, 1); !crosses && d < iso; d = addDays(d, 1)) if (o.days[d]) crosses = true;
  if (crosses) return keep('Those dates cross another booking. Pick an earlier return date, or start after it.');
  if (diffDays(sel.from, iso) > o.maxDays) return keep(`One booking covers up to ${o.maxDays} days.`);
  const n = Math.max(1, diffDays(sel.from, iso));
  return { from: sel.from, to: iso, say: `${shortDate(sel.from)} to ${shortDate(iso)}, ${n} ${n === 1 ? 'day' : 'days'}.${y?.text ? ` On ${shortDate(iso)} the car is ${y.text}.` : ''}`, bad: false };
}
