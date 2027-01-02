import './handovers-due.css';
import Link from '@/components/Link';
import { Act } from '@/features/admin/Act';
import { Card } from '@/features/admin/ui';
import { door } from '@/server/door';
import { addDays, shortDate, torontoParts, torontoToday } from '@/lib/dates';
import { PhoneWork } from '@/features/phone/Work';
import { carRefs } from '@/features/car-picker/model';
import { bookingPics } from '@/server/car-pics';
import { clockText, dayText } from '@/features/field-portal/model';
import { fmtDuration } from './late';
import { More } from '@/features/portal/Chrome';
import { FieldTray } from '@/features/field-portal/FieldTray';
import { fieldTray } from '@/server/field-tray';
import { ReturnedButton } from './ReturnedButton';
import { dayGlance, dueCounts, groupDue, KEEPING, needWords, showOf, type DueRow } from './due';
import { CarBar, CarItems } from '@/components/portal-ui/SortedList';

// REQ-714 (Dec 4): the staff "Check-ins and check-outs" tab ([person 67], BR-451: "a tab that just shows check ins and check out").
// The check-ins and check-outs that are late, due today and due in the next days, one list, a filter for either kind, and one
// tap on a row opens its upload screen (the checklist with the photos). A returned car is also one tap: Returned.
export async function HandoversDue({ userId, aal, base, show, closeHref }: { userId: string; aal?: 'aal1' | 'aal2' | null; base: '/admin' | '/staff'; show?: string;
  /** REQ-1300: Close ended trips, for the roles that open it */ closeHref?: string }) {
  // 7591 (REQ-953): the Camera tab's photos with no booking, for Fleet and Admins (null for anyone else)
  const [rows, tray] = await Promise.all([door<DueRow[]>(userId, 'ops_read', 'handovers_due', {}, aal).catch(() => null), fieldTray(userId, aal)]);
  if (rows === null) return <p className="alert alert--error" role="alert"><span>The list did not load. Reload the page; if it stays empty, tell the office.</span></p>;
  const kind = showOf(show);
  const today = torontoToday();
  const dayOf = (iso: string) => torontoParts(iso).date;
  // a booking whose return time passed too is not a check-in any more: it is closed, from its own page
  const live = rows.filter((r) => !r.ended);
  const ended = rows.length - live.length;
  const groups = groupDue(live, kind, dayOf, today, addDays(today, 1));
  const n = dueCounts(live);
  const pics = await bookingPics(rows.map((r) => r.booking_number));
  const at = (r: DueRow) => `${base}/bookings/${encodeURIComponent(r.booking_number)}`;
  const named = (g: string) => (g === 'Late' || g === KEEPING || g === 'Today' || g === 'Tomorrow' ? g : shortDate(g));
  const acts = (r: DueRow) => <>
    <Act ops action="handover_open" payload={{ booking: r.booking_number, kind: r.kind }} label={r.kind === 'pickup' ? 'Check in' : 'Check out'} variant="primary"
      go={`${at(r)}/handover/{job}`} testId={`due-open-${r.kind}-${r.booking_number}`} />
    {r.kind === 'return' && <ReturnedButton booking={r.booking_number} number={r.booking_number} variant="ghost" refresh={[`${base}/handovers`]} testId={`due-returned-${r.booking_number}`} />}</>;
  const chips: Array<[typeof kind, string, number]> = [['all', 'All', n.all], ['pickup', 'Check-ins', n.pickup], ['return', 'Check-outs', n.return]];
  return (
    <div className="stack" data-testid="handovers-due">
      <ul className="due-glance" data-testid="due-glance">{([['Today', today, true], ['Tomorrow', addDays(today, 1), false]] as const).map(([label, day, isToday]) => {
        const g = dayGlance(live, dayOf, day, isToday);
        return <li key={label}><b>{label}</b><span><strong>{g.out}</strong> out</span><span><strong>{g.back}</strong> back</span>
          <span className={g.need ? 'adm-late' : 'muted'}>{g.need ? `${g.need} need${g.need === 1 ? 's' : ''} something` : 'All set'}</span></li>;
      })}</ul>
      {ended > 0 && <p className="alert alert--warn" role="status" data-testid="due-ended"><span>{ended} booking{ended === 1 ? '' : 's'} ended with no check-in recorded. {closeHref ? <Link prefetch={false} className="link" href={closeHref}>Close {ended === 1 ? 'it' : 'them'}</Link> : 'Fleet closes them.'}</span></p>}
      <nav className="row" aria-label="Show" style={{ flexWrap: 'wrap', gap: 'var(--s-2)' }}>
        {chips.map(([k, label, c]) => <Link key={k} prefetch={false} className={`btn btn--sm ${k === kind ? 'btn--primary' : 'btn--ghost'}`} href={k === 'all' ? `${base}/handovers` : `${base}/handovers?show=${k}`}
          aria-current={k === kind ? 'page' : undefined} data-testid={`due-chip-${k}`}>{label} ({c})</Link>)}
        <Link prefetch={false} className="btn btn--sm btn--ghost" href={`${base}/old-photos?mode=bulk`} data-testid="due-bulk">Upload many photos</Link>
      </nav>
      <CarBar rows={groups.flatMap(([, list]) => list)} />
      {tray && tray.total > 0 && <More summary={`Unsorted photos (${tray.total})`} testId="due-unsorted"><FieldTray tray={tray} bookings={[...new Map(rows.map((r) => [r.booking_number, { number: r.booking_number, label: `${r.booking_number}, ${r.vehicle}` }])).values()]} /></More>}
      {groups.length ? /* order: by day */ groups.map(([g, list]) => (
        <PhoneWork key={g} title={named(g)} count={list.length} testId={`due-group-${g}`} cars={carRefs(list)} carBar={false} rows={list.map((r) => ({ id: `${r.kind}-${r.booking_number}`, href: at(r), title: r.vehicle ?? r.booking_number,
          sub: [r.renter, r.booking_number].filter(Boolean).join(' \u00b7 '), note: [r.late || r.keeping_until ? `${dayText(r.at)}, ${clockText(r.at)}` : clockText(r.at), r.plate].filter(Boolean).join(' \u00b7 '), pic: pics[r.booking_number] ?? null, act: acts(r), testId: `due-${r.kind}-${r.booking_number}`,
          pills: [{ label: r.kind === 'pickup' ? 'Check-in' : 'Check-out' }, ...(r.late ? [{ label: `${r.kind === 'pickup' ? 'Late by' : 'Overdue by'} ${fmtDuration(r.minutes_late)}`, tone: 'red' as const }] : []), ...(r.keeping_until ? [{ label: KEEPING, tone: 'warn' as const }] : []), ...needWords(r).map((label) => ({ label, tone: 'warn' as const }))] }))}>
        <Card title={`${named(g)} (${list.length})`} tone={g === 'Late' ? 'warn' : undefined} testId={`due-group-${g}`}>
          <ul className="due-list">{/* order: the next handover first */ <CarItems rows={list}>{(r) => {
            const needs = needWords(r);
            return (
              <li key={`${r.kind}-${r.booking_number}`} className="due-row" data-testid={`due-${r.kind}-${r.booking_number}`}>
                <span className="due-row__when"><b>{clockText(r.at)}</b>{r.keeping_until ? <span className="muted">{dayText(r.at)}</span> : null}<span className={`due-row__kind is-${r.kind}`}>{r.kind === 'pickup' ? 'Check-in' : 'Check-out'}</span></span>
                <span className="due-row__what"><b>{r.vehicle}</b>{r.plate ? <span className="muted"> {r.plate}</span> : null}
                  <span className="due-row__who"><Link prefetch={false} className="link" href={at(r)}>{r.booking_number}</Link> {r.renter ?? ''}</span>
                  {(r.late || needs.length > 0) && <span className="due-row__needs" data-testid={`due-needs-${r.booking_number}`}>{[r.late ? `Late by ${fmtDuration(r.minutes_late)}${r.minutes_late >= 1440 ? ` (${dayText(r.at)})` : ''}` : '', ...needs].filter(Boolean).join(' · ')}</span>}</span>
                <span className="due-row__do">{acts(r)}</span>
              </li>);
          }}</CarItems>}</ul>
        </Card></PhoneWork>)) : <Card title="Nothing due" testId="due-empty"><p className="small muted">No check-in or check-out is late or due in the next 3 days{kind === 'all' ? '' : kind === 'pickup' ? ' (check-ins)' : ' (check-outs)'}.</p></Card>}
    </div>
  );
}
