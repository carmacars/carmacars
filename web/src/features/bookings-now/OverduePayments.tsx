import './bookings-now.css';
import Link from '@/components/Link';
import { Table } from '@/features/admin/ui';
import { countdown, day, money } from './model';
import { Who } from './parts';
import { overdueSince, type OverdueRow } from './today';

// Bookings > Overdue payments (REQ-1362): every rental whose payment date has passed, however old, and charges still open
// after the return. The oldest debt first.
export function OverduePayments({ rows, base, now }: { rows: OverdueRow[]; base: string; now: number }) {
  return (
    <Table list="overdue-payments" order="the oldest debt first" testId="overdue-payments" rows={rows.map((r) => ({ ...r, id: r.booking_id, vehicle_id: r.car.id, since: overdueSince(r) }))} empty="No payment is overdue."
      cols={[
        { key: 'due_cents', label: 'Overdue', num: true, render: (r) => <b className="bn-red">{money(r.due_cents)}</b> },
        { key: 'since', label: 'Since', render: (r) => <><b>{day(r.since)}</b> <span className="small muted">{countdown(r.since, now).text}</span></> },
        { key: 'renter', label: 'Renter', render: (r) => <Who r={r.renter} booking={r.number} /> },
        { key: 'number', label: 'Booking', render: (r) => <Link prefetch={false} className="link" href={`${base}/bookings/${encodeURIComponent(r.number)}`}>{r.number}</Link> },
        { key: 'car', label: 'Car', render: (r) => <>{r.car.name}{r.car.plate ? <span className="small muted"> {r.car.plate}</span> : null}</> },
        { key: 'what', label: 'For', className: 'wrap', render: (r) => [r.pay.state === 'overdue' ? (r.pay.overdue_count > 1 ? `${r.pay.overdue_count} payments of the rental` : 'The rental') : '', r.later_cents > 0 ? `Charges after the return ${money(r.later_cents)}` : ''].filter(Boolean).join(', ') }
      ]} />
  );
}
