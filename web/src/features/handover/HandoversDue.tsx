import Link from '@/components/Link';
import { Act } from '@/features/admin/Act';
import { Card } from '@/features/admin/ui';
import { door } from '@/server/door';
import { when } from '@/features/agreement/model';
import { addDays, shortDate, torontoParts, torontoToday } from '@/lib/dates';
import { fmtDuration } from './late';
import { More } from '@/features/portal/Chrome';
import { FieldTray } from '@/features/field-portal/FieldTray';
import { fieldTray } from '@/server/field-tray';
import { ReturnedButton } from './ReturnedButton';
import { dueCounts, groupDue, showOf, type DueRow } from './due';

// REQ-714 (Dec 4): the staff "Check-ins and check-outs" tab ([person 67], BR-451: "a tab that just shows check ins and check out").
// The check-ins and check-outs that are late, due today and due in the next days, one list, a filter for either kind, and one
// tap on a row opens its upload screen (the checklist with the photos). A returned car is also one tap: Returned.
export async function HandoversDue({ userId, aal, base, show }: { userId: string; aal?: 'aal1' | 'aal2' | null; base: '/admin' | '/staff'; show?: string }) {
  // 7591 (REQ-953): the Camera tab's photos with no booking, for Fleet and Admins (null for anyone else)
  const [rows, tray] = await Promise.all([door<DueRow[]>(userId, 'ops_read', 'handovers_due', {}, aal).catch(() => null), fieldTray(userId, aal)]);
  if (rows === null) return <p className="alert alert--error" role="alert"><span>The list did not load. Reload the page; if it stays empty, tell the office.</span></p>;
  const kind = showOf(show);
  const today = torontoToday();
  const groups = groupDue(rows, kind, (iso) => torontoParts(iso).date, today, addDays(today, 1));
  const n = dueCounts(rows);
  const chips: Array<[typeof kind, string, number]> = [['all', 'All', n.all], ['pickup', 'Check-ins', n.pickup], ['return', 'Check-outs', n.return]];
  return (
    <div className="stack" data-testid="handovers-due">
      <nav className="row" aria-label="Show" style={{ flexWrap: 'wrap', gap: 'var(--s-2)' }}>
        {chips.map(([k, label, c]) => <Link key={k} prefetch={false} className={`btn btn--sm ${k === kind ? 'btn--primary' : 'btn--ghost'}`} href={k === 'all' ? `${base}/handovers` : `${base}/handovers?show=${k}`}
          aria-current={k === kind ? 'page' : undefined} data-testid={`due-chip-${k}`}>{label} ({c})</Link>)}
        <Link prefetch={false} className="btn btn--sm btn--ghost" href={`${base}/old-photos?mode=bulk`} data-testid="due-bulk">Upload many photos</Link>
      </nav>
      {tray && tray.total > 0 && <More summary={`Unsorted photos (${tray.total})`} testId="due-unsorted"><FieldTray tray={tray} bookings={[...new Map(rows.map((r) => [r.booking_number, { number: r.booking_number, label: `${r.booking_number}, ${r.vehicle}` }])).values()]} /></More>}
      {groups.length ? groups.map(([g, list]) => (
        <Card key={g} title={`${g === 'Late' || g === 'Today' || g === 'Tomorrow' ? g : shortDate(g)} (${list.length})`} tone={g === 'Late' ? 'warn' : undefined} testId={`due-group-${g}`}>
          <ul className="adm-list">{list.map((r) => {
            const b = `${base}/bookings/${encodeURIComponent(r.booking_number)}`;
            return (
              <li key={`${r.kind}-${r.booking_number}`} data-testid={`due-${r.kind}-${r.booking_number}`}>
                <span>{when(r.at)} <Link prefetch={false} className="link" href={b}>{r.booking_number}</Link> {r.renter ?? ''}</span>
                <span className={r.late ? 'small adm-late' : 'small'}>{r.kind === 'pickup' ? (r.late ? `check-in, late by ${fmtDuration(r.minutes_late)}` : 'check-in') : (r.late ? `check-out, overdue by ${fmtDuration(r.minutes_late)}` : 'check-out')}</span>
                <span className="adm-sub">{r.vehicle}{r.plate ? ` · ${r.plate}` : ''}</span>
                <Act ops action="handover_open" payload={{ booking: r.booking_number, kind: r.kind }} label={r.kind === 'pickup' ? 'Check in' : 'Check out'} variant="primary"
                  go={`${b}/handover/{job}`} testId={`due-open-${r.kind}-${r.booking_number}`} />
                {r.kind === 'return' && <ReturnedButton booking={r.booking_number} number={r.booking_number} variant="ghost" refresh={[`${base}/handovers`]} testId={`due-returned-${r.booking_number}`} />}
              </li>);
          })}</ul>
        </Card>)) : <Card title="Nothing due" testId="due-empty"><p className="small muted">No check-in or check-out is late or due in the next 3 days{kind === 'all' ? '' : kind === 'pickup' ? ' (check-ins)' : ' (check-outs)'}.</p></Card>}
    </div>
  );
}
