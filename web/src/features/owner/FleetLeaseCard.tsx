import Link from '@/components/Link';
import { money } from '@/lib/format';
import { day } from './Blocks';
import type { FleetLeaseView } from './types';
import { FLEET_LEASE } from '@/features/app-words/owner-money';

// The fleet supplier's lease in the owner portal (migration 0710): each car, its tier and lease a month, when it went on
// the lease and the next payment date (in arrears, on the 10th, with the owner payouts). The supplier pays CarmaCars no
// fees: there are no invoices or debits. The statements show each payment line.
export function FleetLeaseCard({ lease }: { lease: FleetLeaseView }) {
  const monthly = lease.cars.filter((c) => c.status === 'on_lease').reduce((s, c) => s + (c.monthly_cents ?? 0), 0);
  return (
    <section className="pu-panel" aria-labelledby="ow-fleet" data-testid="owner-fleet-lease">
      <div className="pu-panel__head"><h2 className="pu-title" id="ow-fleet">{FLEET_LEASE.title}</h2><Link prefetch={false} className="link small" href="/owner/money">{FLEET_LEASE.statements}</Link></div>
      <p className="small">
        {lease.cars.some((c) => c.status === 'on_lease') ? <>{FLEET_LEASE.leases(lease.cars.filter((c) => c.status === 'on_lease').length)}<b>{money(monthly)}</b>{FLEET_LEASE.aMonth}</> : null}
        {lease.next_payment_on ? <>{FLEET_LEASE.next}<b data-testid="owner-fleet-next">{day(lease.next_payment_on)}</b>{FLEET_LEASE.forMonthBefore}</> : null}
        {FLEET_LEASE.noFees}
      </p>
      {lease.cars.length ? (
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Your cars"><table className="pu-table" data-testid="owner-fleet-cars">
          <thead><tr>{FLEET_LEASE.head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>{/* order: the cars on the lease */ lease.cars.map((c) => (
            <tr key={c.vehicle_id}>
              <td className="pu-table__lead"><Link prefetch={false} className="link" href={`/owner/vehicles/${c.vehicle_id}`}>{c.name}</Link>{c.plate ? <small className="muted"> · {c.plate}</small> : null}</td>
              <td data-label={FLEET_LEASE.head[1]}>{c.tier === 'troubled' ? FLEET_LEASE.troubled : c.tier === 'regular' ? FLEET_LEASE.regular : '-'}</td>
              <td data-label={FLEET_LEASE.head[2]}>{c.monthly_cents !== null ? money(c.monthly_cents) : '-'}</td>
              <td data-label={FLEET_LEASE.head[3]}>{c.delivered_on ? day(c.delivered_on) : <span className="muted">{FLEET_LEASE.waiting}</span>}</td>
              <td data-label={FLEET_LEASE.head[4]}>{c.next_payment_on ? day(c.next_payment_on) : '-'}</td>
            </tr>))}</tbody>
        </table></div>
      ) : <p className="small muted">{FLEET_LEASE.noCar} <Link prefetch={false} className="link" href="/list-your-car/apply">{FLEET_LEASE.addCar}</Link>.</p>}
      <p className="small muted">{FLEET_LEASE.foot} <Link prefetch={false} className="link" href="/owner/documents">{FLEET_LEASE.documents}</Link>.</p>
    </section>
  );
}
