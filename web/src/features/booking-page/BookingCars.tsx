import Link from '@/components/Link';
import { money } from '@/lib/format';
import { when } from '@/features/agreement/model';
import { depositLine, type BookingCarsData, type CarSegment } from './booking-cars';

// REQ-1244 (the owner Dec 16: "There still isn't a smooth workflow for car swaps or car changes for bookings that have multiple
// cars ... switching into a different car with the same deposit applied to it, then switching again and switching again,
// this should all be reflected very easily"): the cars of one booking as a timeline, each with its dates, days and share of
// the rental, and the one deposit under it. The days are those owner statements use (app.booking_segments, 0025), so what
// is shown here is what each owner is paid for. Swap car (on trip) and Change the car (before pickup) are on the page's actions.
export type { BookingCarsData, CarSegment };

export function BookingCars({ d, vehicleBase, showMoney }: { d: BookingCarsData; vehicleBase: string | null; showMoney: boolean }) {
  return (
    <div className="stack" data-testid="booking-cars">
      <ol className="adm-list" data-testid="booking-cars-list">
        {/* order: the cars of one rental in turn */ /* cars: one rental */ d.segments.map((s) => (
          <li key={s.seq} className="stack" data-testid={`booking-car-${s.seq}`} style={{ gap: 'var(--s-1)' }}>
            <span><b>{s.seq}. {vehicleBase ? <Link prefetch={false} className="link" href={`${vehicleBase}/${s.vehicle_id}`}>{s.car}</Link> : s.car}</b>{s.plate ? `, ${s.plate}` : ''}{s.current && d.cars > 1 ? ' (now)' : ''}</span>
            <span className="small">{when(s.from)} to {s.is_last ? `${when(s.to)} (the return)` : when(s.to)}: {s.days} day{s.days === 1 ? '' : 's'}{showMoney ? `, ${money(s.rental_cents, { cents: true })} of the rental` : ''}</span>
            {(s.owner || s.reason) && <span className="small muted">{[s.owner ? `Owner: ${s.owner}` : '', s.reason && s.seq > 1 ? `Swapped in: ${s.reason}` : ''].filter(Boolean).join('. ')}</span>}
          </li>))}
      </ol>
      <p className="small" data-testid="booking-cars-deposit">{depositLine(d)}{d.cars > 1 ? ' The rental and each owner\u2019s share are split by the days of each car.' : ''}</p>
    </div>
  );
}
