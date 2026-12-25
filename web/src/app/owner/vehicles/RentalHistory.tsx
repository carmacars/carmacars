import Link from '@/components/Link';
import type { SessionUser } from '@/lib/auth';
import { money } from '@/lib/format';
import { SortSelect } from '@/features/admin/SortTable';
import { listSort } from '@/server/list-sorts';
import { ownerRentalHistory } from '@/server/owner/data';
import { carText, earnedText, historyHref, pageCount, stateLabel, summaryText, torontoWhen, type HistoryQuery } from '@/features/owner/history';

// Cars > Bookings > Rental history (r44, 2830): every rental your cars have been on, newest first (REQ-1336), one
// car or all, 50 a page. Only what an owner may see: no renter, payment, deposit or insurer details, and your earnings as
// your approved statements carried them.
export async function RentalHistory({ user, q }: { user: SessionUser; q: HistoryQuery }) {
  const newest = (await listSort(q.sort ?? undefined, 'owner-rental-history', ['newest', 'oldest'])) === 'newest';
  const h = await ownerRentalHistory(user, q, newest).catch((e) => { console.error('owner rental history', e instanceof Error ? e.message : e); return null; });
  if (!h) return <section className="stack" id="rental-history" aria-labelledby="ow-rh"><h2 className="pt-section-title" id="ow-rh">Rental history</h2><p className="pt-empty muted">Your rental history could not be loaded just now. Try again in a moment.</p></section>;
  const pages = pageCount(h.count);
  const page = Math.min(q.page, pages);
  const first = h.count ? h.offset + 1 : 0;
  const last = h.offset + h.rows.length;
  return (
    <section className="stack" id="rental-history" aria-labelledby="ow-rh" data-testid="owner-rental-history">
      <h2 className="pt-section-title" id="ow-rh">Rental history</h2>
      <p className="small muted">Every rental your cars have been on. Your earnings are what your approved statements carried for each rental.</p>
      <dl className="pt-dl pt-dl--money" data-testid="owner-rental-history-totals">
        <div><dt>Rentals</dt><dd>{h.count}</dd></div>
        <div><dt>Rental days</dt><dd>{h.days}</dd></div>
        <div><dt>On your statements</dt><dd>{money(h.earned_cents, { cents: true })}</dd></div>
        <div><dt>Not yet on a statement</dt><dd>{h.not_on_statement}</dd></div>
      </dl>
      <p className="vh">{summaryText(h)}</p>
      <form method="get" action="/owner/vehicles#rental-history" className="row" style={{ gap: 'var(--s-2)', flexWrap: 'wrap', alignItems: 'end' }}>
        <input type="hidden" name="tab" value="bookings" />
        {q.sort && <input type="hidden" name="sort" value={q.sort} />}
        <div className="field"><label className="label" htmlFor="ow-rh-car">Car</label>
          <select className="select" id="ow-rh-car" name="car" defaultValue={q.car ?? ''}>
            <option value="">All cars</option>
            {h.cars.map((c) => <option key={c.vehicle_id} value={c.vehicle_id}>{carText({ car: c.name, plate: c.plate })}</option>)}
          </select></div>
        <button className="btn btn--ghost btn--sm" type="submit">Show</button>
      </form>
      <div className="adm-sortbar"><SortSelect list="owner-rental-history" options={['newest', 'oldest']} def="newest" /></div>
      {h.rows.length ? <>
        <p className="small muted" aria-live="polite">Showing {first} to {last} of {h.count}, {newest ? 'newest' : 'oldest'} first.</p>
        <div className="table-scroll adm-scroll" tabIndex={0} role="region" aria-label="Rental history">
          <table className="adm-table adm-table--dense adm-table--cards ow-rh">
            <thead><tr><th scope="col">Booking</th><th scope="col">Car</th><th scope="col">Pickup</th><th scope="col">Return</th><th scope="col" className="num">Days</th><th scope="col">Status</th><th scope="col" className="num">Your earnings</th></tr></thead>
            <tbody>{/* order: paged and sorted in SQL by the chosen sort (owner-rental-history) */ h.rows.map((r) => (
              <tr key={`${r.booking_id}-${r.vehicle_id}`} data-testid="owner-rental-history-row" data-state={r.state}>
                <td data-label="Booking">{r.booking_number ?? ''}</td>
                <td data-label="Car">{carText(r)}</td>
                <td data-label="Pickup">{torontoWhen(r.pickup_at)}</td>
                <td data-label="Return">{torontoWhen(r.return_at)}</td>
                <td className="num" data-label="Days">{r.days}</td>
                <td data-label="Status">{stateLabel(r.state)}</td>
                <td className={r.earned_cents === null ? 'muted' : 'num'} data-label="Your earnings">{earnedText(r)}</td>
              </tr>))}
            </tbody>
          </table>
        </div>
        {pages > 1 && <nav className="row" style={{ gap: 'var(--s-2)', flexWrap: 'wrap', alignItems: 'center' }} aria-label="Rental history pages">
          {page > 1 && <Link prefetch={false} className="btn btn--ghost btn--sm" href={historyHref(q, { page: page - 1 })}>Previous</Link>}
          <span className="small">Page {page} of {pages}</span>
          {page < pages && <Link prefetch={false} className="btn btn--ghost btn--sm" href={historyHref(q, { page: page + 1 })}>Next</Link>}
        </nav>}
      </> : <p className="pt-empty muted">{q.car ? 'No rentals on this car yet.' : 'No rentals on your cars yet.'}</p>}
      <p className="small muted">Times are Toronto time. A cancelled booking is listed only when a charge was kept, with your part of it. Renter details, payments and deposits stay with CarmaCars.</p>
    </section>
  );
}
