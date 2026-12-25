'use client';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { DAYS, MONTHS, addDays, diffDays, dow, longDate, shortDate, dayAsWritten } from '@/lib/dates';
import { dayState, partText, type Block } from './availability';
import { CAL } from './date-copy';

// The calendar of prototype/DESIGN.md (CC.Calendar): one or two months, a range picked with two
// taps, unavailable days hatched and struck, part days half hatched (the 2 hour turnaround next to
// another booking), role="grid" with arrow keys, Page Up and Down, Home and End.
export interface CalendarProps {
  months?: 1 | 2;
  min: string;
  today: string;
  blocks?: Block[];
  from?: string;
  to?: string;
  maxDays: number;
  legend?: boolean;
  /** Release 27 (the shared date pickers): the last day that can be picked, one date instead of a range, and no status line */
  max?: string;
  single?: boolean;
  bare?: boolean;
  /** the day the first month opens on when nothing is picked yet (default: min) */
  start?: string;
  onChange?: (v: { from: string; to: string }) => void;
}

const ym = (s: string, n: number) => { let y = +s.slice(0, 4); let m = +s.slice(5, 7) - 1 + n; y += Math.floor(m / 12); m = ((m % 12) + 12) % 12; return `${y}-${String(m + 1).padStart(2, '0')}`; };

export function Calendar({ months = 1, blocks = [], maxDays, legend = true, single = false, bare = false, onChange, ...given }: CalendarProps) {
  // REQ-1343 (Dec 25): a day that is not YYYY-MM-DD (12/25/2026, as Chrome 110 to 112 write it) made a month of NaN days and
  // took the whole page down. It is read as that day; anything else counts as not given. The clock is never read here (REQ-1302).
  const day = dayAsWritten;
  const today = day(given.today) || day(given.min) || day(given.from) || '2026-01-01', min = day(given.min) || today;
  const from = day(given.from), to = day(given.to), max = day(given.max), start = day(given.start);
  const sel = { from, to };
  const [focusState, setFocus] = useState(from || start || min);
  const [view, setView] = useState((from || start || min).slice(0, 7));
  const span = () => {
    if (!from || !to) return { msg: '', bad: false };
    const n = Math.max(1, diffDays(from, to));
    return { msg: `${shortDate(from)} to ${shortDate(to)}, ${n} ${n === 1 ? 'day' : 'days'}.`, bad: false };
  };
  const [status, setStatus] = useState<{ msg: string; bad: boolean }>(span);
  // Dates set outside the calendar (a "nearest free dates" button, taken dates cleared): the month and the line under it
  // follow them (REQ-1311: the line kept the taken dates after the free ones were chosen).
  const [seen, setSeen] = useState(sel);
  if (from !== seen.from || to !== seen.to) {
    setSeen(sel); setStatus(span());
    if (from && from !== seen.from) { setFocus(from); setView(from.slice(0, 7)); }
  }
  // useId, not a module counter: the server and the browser count differently, so a counter's ids broke hydration
  const uid = `cal${useId().replace(/[^\w-]/g, '')}`;
  const root = useRef<HTMLDivElement>(null);
  const wantFocus = useRef(false);


  const state = useMemo(() => (iso: string) => dayState(iso, blocks), [blocks]);
  const isBooked = (iso: string) => !!state(iso)?.full;
  const partOf = (iso: string) => { const d = state(iso); return d && !d.full ? d : null; };
  const crosses = (a: string, z: string) => {
    const x = partOf(a); const y = partOf(z);
    if ((x && x.freeUntil != null) || (y && y.freeFrom != null)) return true;
    for (let d = addDays(a, 1); d < z; d = addDays(d, 1)) if (state(d)) return true;
    return false;
  };

  // 2026-11-06: a page left open past midnight into a new month kept showing the old month ("October 2026" on November 1,
  // every day of it past): the first day that can be picked moves on, so the month shown and the focus move with it
  const focus = focusState < min ? min : focusState;
  // keep the focused day inside the months shown
  let shownView = view < min.slice(0, 7) ? min.slice(0, 7) : view;
  if (focus < `${shownView}-01`) shownView = focus.slice(0, 7);
  const last = ym(shownView, months - 1);
  if (focus.slice(0, 7) > last) shownView = ym(focus.slice(0, 7), -(months - 1));

  useEffect(() => {
    if (!wantFocus.current) return;
    wantFocus.current = false;
    root.current?.querySelector<HTMLButtonElement>(`[data-date="${focus}"]`)?.focus();
  });

  const say = (msg: string, bad = false) => setStatus({ msg, bad });
  function pick(iso: string) {
    if (iso < min) return say(single ? 'That date is not available.' : 'That date has passed.', true);
    if (max && iso > max) return say('That date is too far ahead.', true);
    if (single) { setFocus(iso); setView(iso.slice(0, 7)); wantFocus.current = true; onChange?.({ from: iso, to: iso }); return; }
    if (isBooked(iso)) return say(`${shortDate(iso)} is not available for this car.`, true);
    let next = sel;
    if (!sel.from || sel.to || iso < sel.from) {
      next = { from: iso, to: '' };
      const pp = partOf(iso);
      say(`Pickup ${shortDate(iso)}${pp ? ', ' + partText(pp) : ''}. Now pick a return date.`);
    } else {
      if (crosses(sel.from, iso)) return say('Those dates cross another booking. Pick an earlier return date, or start after it.', true);
      if (diffDays(sel.from, iso) > maxDays) return say(`One booking covers up to ${maxDays} days.`, true);
      next = { from: sel.from, to: iso };
      const n = Math.max(1, diffDays(sel.from, iso)); const zp = partOf(iso);
      say(`${shortDate(sel.from)} to ${shortDate(iso)}, ${n} ${n === 1 ? 'day' : 'days'}.${zp ? ` On ${shortDate(iso)} the car is ${partText(zp)}.` : ''}`);
    }
    setSeen(next); setFocus(iso); setView(iso.slice(0, 7)); wantFocus.current = true;
    onChange?.(next);
  }

  function onKey(e: React.KeyboardEvent<HTMLDivElement>) {
    const day = (e.target as HTMLElement).closest<HTMLElement>('[data-date]');
    if (!day) return;
    const d = day.dataset.date!;
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, PageDown: 28, PageUp: -28 };
    let next: string | undefined;
    if (e.key in steps) next = addDays(d, steps[e.key]!);
    else if (e.key === 'Home') next = addDays(d, -dow(d));
    else if (e.key === 'End') next = addDays(d, 6 - dow(d));
    if (next) { e.preventDefault(); if (next < min) next = min; if (max && next > max) next = max; setFocus(next); setView(next.slice(0, 7)); wantFocus.current = true; }
  }

  const monthsList = Array.from({ length: months }, (_, i) => ym(shownView, i));
  const a = +shownView.slice(5, 7) - 1;
  const title = months === 1 ? `${MONTHS[a]} ${shownView.slice(0, 4)}` : `${MONTHS[a]} and ${MONTHS[(a + 1) % 12]}`;
  const focusInView = monthsList.includes(focus.slice(0, 7));

  return (
    <div className={`cal${months === 2 ? ' cal--two' : ''}`} ref={root} onKeyDown={onKey}>
      <div className="cal__head">
        <button type="button" className="icon-btn" aria-label={CAL.prev} disabled={shownView <= min.slice(0, 7)}
          onClick={() => { const v = ym(shownView, -1); setView(v); setFocus(`${v}-01` < min ? min : `${v}-01`); }} title={((shownView <= min.slice(0, 7))) ? 'This is the first month you can choose' : undefined}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4l-6 6 6 6" fill="none" stroke="currentColor" strokeWidth="2" /></svg>
        </button>
        <div className="cal__title" id={uid} aria-live="polite">{title}</div>
        <button type="button" className="icon-btn" aria-label={CAL.next} disabled={!!max && last >= max.slice(0, 7)}
          onClick={() => { const v = ym(shownView, 1); setView(v); setFocus(`${v}-01`); }} title={((!!max && last >= max.slice(0, 7))) ? 'This is the last month you can choose' : undefined}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 4l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" /></svg>
        </button>
      </div>
      <div className="cal__months">
        {/* order: a calendar */ monthsList.map((m, mi) => {
          const y = +m.slice(0, 4); const mo = +m.slice(5, 7) - 1;
          const first = new Date(Date.UTC(y, mo, 1)).getUTCDay(); const n = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
          const cells: (string | null)[] = [...Array(first).fill(null), ...Array.from({ length: n }, (_, i) => `${m}-${String(i + 1).padStart(2, '0')}`)];
          while (cells.length % 7) cells.push(null);
          const rows = Array.from({ length: cells.length / 7 }, (_, r) => cells.slice(r * 7, r * 7 + 7));
          const firstFree = cells.find((c) => c && c >= min);
          return (
            <div key={m}>
              {months > 1 && <div className="cal__month-name">{MONTHS[mo]} {y}</div>}
              <table role="grid" aria-labelledby={uid}>
                <thead><tr>{CAL.dow.map((d, i) => <th key={d} scope="col" abbr={DAYS[i]}>{d}</th>)}</tr></thead>
                <tbody>{/* order: a calendar */ rows.map((row, ri) => (
                  <tr key={ri}>{/* order: a calendar */ row.map((iso, ci) => {
                    if (!iso) return <td key={ci}></td>;
                    const cls = ['cal__day']; let dis = false; let label = longDate(iso);
                    const part = partOf(iso);
                    if (iso < min) { cls.push('is-past'); dis = true; label += single ? ', not available' : ', in the past'; }
                    else if (max && iso > max) { cls.push('is-past'); dis = true; label += ', not available'; }
                    else if (isBooked(iso)) { cls.push('is-booked'); dis = true; label += ', not available'; }
                    else if (part) { cls.push('is-part'); label += ', partly available, ' + partText(part); }
                    if (iso === today) cls.push('is-today');
                    const isStart = !!sel.from && iso === sel.from; const isEnd = !!sel.to && iso === sel.to;
                    if (isStart) { cls.push('is-start'); label += single ? ', selected' : ', pickup date'; }
                    if (isEnd) { cls.push('is-end'); if (!single) label += ', return date'; }
                    if (sel.from && sel.to && iso > sel.from && iso < sel.to) cls.push('is-in');
                    const tab = focusInView ? iso === focus : mi === 0 && iso === firstFree;
                    return (
                      <td key={ci}>
                        <button type="button" className={cls.join(' ')} data-date={iso} tabIndex={tab ? 0 : -1} aria-label={label}
                          aria-disabled={dis || undefined} aria-pressed={isStart || isEnd || undefined} onClick={() => pick(iso)}>
                          {+iso.slice(8)}
                        </button>
                      </td>
                    );
                  })}</tr>
                ))}</tbody>
              </table>
            </div>
          );
        })}
      </div>
      {!bare && <p className={`cal__status${status.bad ? ' red strong' : ''}`} role="status" aria-live="polite">{status.msg}</p>}
      {legend && !bare && (
        <div className="cal__legend" aria-hidden="true">
          <span><i className="k-sel"></i>{CAL.legend[0]}</span><span><i className="k-booked"></i>{CAL.legend[1]}</span>
          <span><i className="k-part"></i>{CAL.legend[2]}</span><span><i className="k-open"></i>{CAL.legend[3]}</span>
        </div>
      )}
    </div>
  );
}
