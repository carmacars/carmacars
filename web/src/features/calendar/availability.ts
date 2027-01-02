import { addDays, clock, diffDays, minutesToClock, parse, shortDate, torontoParts } from '../../lib/dates.ts';

// Availability on Toronto wall-clock minutes. A block is [start, end) in "minutes since the epoch
// on the Toronto calendar" (the date's UTC midnight in minutes plus the minutes of the day). The
// database already widened each booking by the turnaround buffer (public_vehicle_calendar).
export type Block = [number, number];

export const at = (iso: string, time = '00:00') => {
  const [h, m] = time.split(':').map(Number);
  return parse(iso).getTime() / 6e4 + h! * 60 + m!;
};

export function blocksFromCalendar(rows: { unavailable_from: string; unavailable_to: string }[]): Block[] {
  return rows.map((r) => {
    const a = torontoParts(r.unavailable_from); const b = torontoParts(r.unavailable_to);
    return [at(a.date) + a.minutes, at(b.date) + b.minutes];
  });
}

export interface DayState { full?: boolean; freeFrom?: number; freeUntil?: number }

export function dayState(iso: string, blocks: Block[]): DayState | null {
  const s = at(iso); const e = s + 1440; let st: DayState | null = null;
  for (const [a, b] of blocks) {
    if (a <= s && b >= e) return { full: true };
    if (a < e && b > s) {
      st = st ?? {};
      if (b < e) st.freeFrom = Math.max(st.freeFrom ?? 0, b - s);
      if (a > s) st.freeUntil = Math.min(st.freeUntil ?? 1440, a - s);
    }
  }
  return st;
}

export const clash = (from: string, tf: string, to: string, tt: string, blocks: Block[]) => {
  const a = at(from, tf); const z = at(to, tt);
  return blocks.some(([s, e]) => a < e && z > s);
};

/** REQ-1311: the nearest stretches of the same length that are free, before and after the dates asked for. `until` is the
 *  last day the calendar was read for: nothing is offered past it. */
export function nearestFree(o: { from: string; tf: string; to: string; tt: string; blocks: Block[]; earliest: number; until: string }): Array<{ from: string; to: string }> {
  const find = (step: 1 | -1) => {
    for (let n = 1; n <= 90; n++) {
      const from = addDays(o.from, n * step); const to = addDays(o.to, n * step);
      if (to > o.until || at(from, o.tf) < o.earliest) return null;
      if (!clash(from, o.tf, to, o.tt, o.blocks)) return { from, to };
    }
    return null;
  };
  return [find(-1), find(1)].filter((x) => x !== null);
}

export const partText = (p: DayState) =>
  p.freeFrom != null && p.freeUntil != null ? `available from ${minutesToClock(p.freeFrom)} to ${minutesToClock(p.freeUntil)}`
    : p.freeFrom != null ? `available from ${minutesToClock(p.freeFrom)}` : `available until ${minutesToClock(p.freeUntil ?? 0)}`;

/** Problems with chosen times: the notice period and the turnaround around other bookings. */
export function timeProblem(o: { name?: string; from: string; tf: string; to: string; tt: string; blocks: Block[]; todayIso: string; nowMinutes: number; noticeMinutes: number; noticeText: string; turnaroundText: string }): string {
  const earliest = at(o.todayIso) + o.nowMinutes + o.noticeMinutes;
  if (at(o.from, o.tf) < earliest) {
    const e = earliest - at(o.from);
    return e < 1440 && e >= 0
      ? `Pickup needs at least ${o.noticeText}’ notice. The earliest on ${shortDate(o.from)} is ${minutesToClock(Math.ceil(e / 30) * 30).replace(/\.$/, '')}.`
      : `Pickup needs at least ${o.noticeText}’ notice.`;
  }
  if (clash(o.from, o.tf, o.to, o.tt, o.blocks)) {
    const car = o.name ? `The ${o.name}` : 'The car';
    const a = dayState(o.from, o.blocks); const z = dayState(o.to, o.blocks);
    if (a?.freeFrom != null) return `${car} is available from ${minutesToClock(a.freeFrom)} on ${shortDate(o.from)}, ${o.turnaroundText} after the booking before yours. Choose a later pickup time.`;
    if (z?.freeUntil != null) return `${car} has to be back by ${minutesToClock(z.freeUntil)} on ${shortDate(o.to)}, ${o.turnaroundText} before the next booking. Choose an earlier return time.`;
    return `Those times cross another booking of ${o.name ? 'the ' + o.name : 'this car'}.`;
  }
  return '';
}

export const daysBetween = (a: string, b: string) => diffDays(a, b);
export { addDays, clock };
