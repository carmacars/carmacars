import Link from '@/components/Link';
import { Card } from '@/features/admin/ui';
import { rpc } from '@/lib/db/repo';
import { when } from '@/features/agreement/model';
import { boardSteps, openSteps, type BoardRow } from './board';
import { CarBar, CarItems } from '@/components/portal-ui/SortedList';

// REQ-190: the staff Today board. Every confirmed booking whose pickup is near or past stays on it with its two steps, the
// payment and the pickup, each open until it is recorded. It never drops off while it waits for either (migration 5920).
export async function BookedBoard({ userId, base }: { userId: string; base: '/admin' | '/staff' }) {
  const rows = ((await rpc('server_today_board', { p_user: userId }, { role: 'service_role' }).catch(() => [])) ?? []) as unknown as BoardRow[];
  return (
    <Card title={`Booked: open steps (${openSteps(rows)})`} testId="today-board">
      {rows.length ? <><CarBar rows={rows} /><ul className="adm-list">{/* order: the next pickup first */ <CarItems rows={rows}>{(r) => (
        <li key={r.booking_number} data-testid={`today-board-${r.booking_number}`}>
          <span>{when(r.pickup_at)} <Link prefetch={false} className="link" href={`${base}/bookings/${encodeURIComponent(r.booking_number)}`}>{r.booking_number}</Link> {r.renter ?? ''}</span>
          <span className="adm-sub">{r.vehicle}</span>
          <span className="small">{boardSteps(r).map((s) => <span key={s.key} className={s.open ? (s.late ? 'adm-late' : undefined) : 'muted'} data-testid={`board-${s.key}-${s.open ? 'open' : 'done'}`}>{s.open ? '○' : '✓'} {s.label}{'  '}</span>)}</span>
        </li>)}</CarItems>}</ul></> : <p className="small muted">No booked car waits for a payment or a pickup.</p>}
    </Card>
  );
}
