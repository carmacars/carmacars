import Link from '@/components/Link';
import { money } from '@/lib/format';
import { when } from '@/features/agreement/model';
import { Act } from './Act';

// REQ-1289: what sending this offer would do, said before it is sent (app.send_checks, migration 7422): no Ontario main
// driver, a price line that would change, and other open requests or offers of the same renter or on the same car.
export interface Checks {
  main_driver_needed: boolean; total_now_cents: number; total_after_cents: number; price_problem: string | null;
  changes: Array<{ label: string; now_cents: number | null; after_cents: number | null }>;
  others: Array<{ id: string; booking_number: string; status: string; renter: string | null; car: string | null; pickup_at: string; return_at: string; total_cents: number; same_renter: boolean; same_car: boolean }>;
}
const KIND: Record<string, string> = { requested: 'request', offered: 'offer' };
const amount = (c: number | null) => (c === null ? 'none' : money(c, { cents: true }));

export const hasWarnings = (c: Checks | null) => !!c && (c.main_driver_needed || c.changes.length > 0 || c.others.length > 0 || !!c.price_problem);

export function SendChecks({ c, bookings, admin, refresh }: { c: Checks | null; bookings: string; admin: boolean; refresh: string[] }) {
  if (!c || !hasWarnings(c)) return null;
  return (
    <div className="stack" id="send-checks" data-testid="send-checks">
      {c.main_driver_needed && <p className="alert alert--warn" role="note" data-testid="send-checks-driver"><span className="alert__title">No Ontario main driver</span>
        <span>The licence sent is from outside Ontario. The offer can be sent, and nothing extra is charged for this person. An Ontario main driver has to be added before pickup.</span></p>}
      {c.price_problem && <p className="alert alert--error" role="alert" data-testid="send-checks-problem"><span>The price cannot be worked out: {c.price_problem}</span></p>}
      {c.changes.length > 0 && <div className="alert alert--warn stack" role="note" data-testid="send-checks-price">
        <span className="alert__title">Sending changes the total: {amount(c.total_now_cents)} to {amount(c.total_after_cents)}</span>
        <ul className="small">{c.changes.map((x, i) => <li key={`${i}:${x.label}`}>{x.label}: {amount(x.now_cents)} to {amount(x.after_cents)}</li>)}</ul>
      </div>}
      {c.others.length > 0 && <div className="alert alert--warn stack" role="note" data-testid="send-checks-others">
        <span className="alert__title">Also open for this renter or these dates</span>
        {/* order: the overlapping bookings by time */ /* cars: one person's bookings */ c.others.map((o) => <div key={o.id} className="row small">
          <Link prefetch={false} className="link" href={`${bookings}/${o.booking_number}`}>{o.booking_number}</Link>
          <span>{KIND[o.status] ?? 'booking'}, {o.car ?? 'car'}, {when(o.pickup_at)} to {when(o.return_at)}{admin && o.renter ? `, ${o.renter}` : ''} ({o.same_renter ? 'same renter' : 'same car'})</span>
          {admin && o.status === 'requested' && <Act action="decline_request" payload={{ booking: o.id }} label="Decline" title={`Decline ${o.booking_number}`} refresh={refresh} testId={`send-checks-decline-${o.booking_number}`}
            fields={[{ name: 'note', label: 'Reason and any alternative', type: 'textarea', required: true }]} />}
        </div>)}
      </div>}
    </div>
  );
}
