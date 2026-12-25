import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { ChromePageHeader } from '@/features/portal/Chrome';
import { MoneySummary } from '@/components/portal-ui';
import { requireOwner, ownerCarEarnings } from '@/server/owner/data';
import { money } from '@/lib/format';
import { when } from '@/features/agreement/model';
import { torontoToday } from '@/lib/nav/range';
import { RULE_SHORT, lineLabel, monthName, monthOf, shiftMonth } from '@/features/car-earnings/model';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Earnings by car', path: '/owner/earnings', noindex: true, description: 'What each of your cars earned in a month, booking by booking.' });

// Earnings by car and month (REQ-974, migration 7530): the owner's own cars, each booking that ended in the month with your revenue, the
// management fee and your share, the month and the total since the car was added, what you were billed, and the CSV and PDF. Only a
// shareholder owner sees what the renter was charged and paid and the protection plan (REQ-973; the 1830 privacy rule for the rest).
const $ = (c: number | null | undefined) => money(c ?? 0, { cents: true });
export default async function OwnerEarningsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ user }, sp] = await Promise.all([requireOwner('/owner/earnings'), searchParams]);
  const month = monthOf(sp.month, torontoToday());
  const car = sp.car && /^[0-9a-f-]{36}$/i.test(sp.car) ? sp.car : null;
  const x = await ownerCarEarnings(user, month, car);
  const q = (p: Record<string, string | null>) => `/owner/earnings?${new URLSearchParams(Object.entries({ month, car, ...p }).filter((e): e is [string, string] => !!e[1])).toString()}`;
  const file = (format: string) => `/owner/earnings/file?${new URLSearchParams({ month, format, ...(car ? { car } : {}) }).toString()}`;
  return (
    <>
      <ChromePageHeader title="Earnings by car" kicker={<Link prefetch={false} className="link" href="/owner">Earnings</Link>} purpose={RULE_SHORT}
        action={<div className="row"><a className="btn btn--ghost btn--sm" href={file('csv')} data-testid="oe-csv">CSV</a><a className="btn btn--ghost btn--sm" href={file('pdf')} target="_blank" rel="noreferrer" data-testid="oe-pdf">PDF</a></div>} />
      <div className="row" data-testid="oe-month">
        <Link prefetch={false} className="btn btn--ghost btn--sm" href={q({ month: shiftMonth(month, -1) })} aria-label="Earlier month">‹</Link>
        <b>{monthName(month)}</b>
        <Link prefetch={false} className="btn btn--ghost btn--sm" href={q({ month: shiftMonth(month, 1) })} aria-label="Later month">›</Link>
        {car && <Link prefetch={false} className="link small" href={q({ car: null })}>All your cars</Link>}
      </div>
      {x.cars.length === 0 && <p className="muted">No car to show for this month.</p>}
      {/* order: the cars in the order of the owner's list */ x.cars.map((c) => (
        <section key={c.vehicle_id} className="pu-panel" aria-labelledby={`oe-${c.vehicle_id}`} data-testid="oe-car">
          <div className="pu-panel__head"><h2 className="pu-title" id={`oe-${c.vehicle_id}`}>{c.name}{c.plate ? ` (${c.plate})` : ''}</h2>
            {!car && <Link prefetch={false} className="link small" href={q({ car: c.vehicle_id })}>Only this car</Link>}</div>
          <div className="pu-grid-2">
            <MoneySummary label={monthName(month)} rows={[
              { label: `${monthName(month)}: bookings`, value: c.month.bookings },
              ...(x.shareholder ? [{ label: 'Charged to renters, before HST', value: $(c.month.charged_cents) }] : []),
              { label: 'Your revenue', value: $(c.month.owner_revenue_cents) }, { label: 'Management fee', value: $(-(c.month.management_fee_cents ?? 0)) }]}
              total={{ label: 'Your share', value: $(c.month.owner_payout_cents), testId: 'oe-month-share' }} />
            <MoneySummary label={`Since ${when(`${c.added_on}T12:00:00Z`, false)}`} rows={[
              { label: `Since ${when(`${c.added_on}T12:00:00Z`, false)}: bookings`, value: c.since.bookings },
              ...(x.shareholder ? [{ label: 'Charged to renters, before HST', value: $(c.since.charged_cents) }] : []),
              { label: 'Your revenue', value: $(c.since.owner_revenue_cents) }, { label: 'Management fees', value: $(-(c.since.management_fee_cents ?? 0)) }]}
              total={{ label: 'Your share', value: $(c.since.owner_payout_cents), testId: 'oe-since-share' }} />
          </div>
          {c.bookings.length > 0 ? (
            <div className="ow-months__table" role="region" aria-label={`Bookings of ${c.name}`}>
              <table className="pu-table">
                <thead><tr><th scope="col">Booking</th><th scope="col">Charges</th>{x.shareholder && <th scope="col" className="num">Paid</th>}<th scope="col" className="num">Your revenue</th><th scope="col" className="num">Fee</th><th scope="col" className="num">Your share</th></tr></thead>
                <tbody>{/* order: one month's bookings, as on the statement */ c.bookings.map((b) => (
                  <tr key={b.booking_id} data-testid="oe-booking">
                    <th scope="row" data-label="Booking">{b.booking_number}
                      <span className="small muted"> {when(b.pickup_at, false)} to {when(b.return_at, false)}{b.in_progress ? ', not ended yet' : ''}{b.statement_number ? `, statement ${b.statement_number}` : ''}</span></th>
                    <td data-label="Charges" className="small">{Object.entries(b.groups ?? {}).map(([k, v]) => `${lineLabel(k)} ${$(v)}`).join(', ')}</td>
                    {x.shareholder && <td className="num" data-label="Paid">{$(b.paid_cents)}{b.owing_cents ? <span className="small muted"> ({$(b.owing_cents)} owed)</span> : null}</td>}
                    <td className="num" data-label="Your revenue">{b.owner_revenue_cents === undefined ? 'When it ends' : $(b.owner_revenue_cents)}</td>
                    <td className="num" data-label="Fee">{b.management_fee_cents === undefined ? '' : $(b.management_fee_cents)}</td>
                    <td className="num" data-label="Your share">{b.owner_payout_cents === undefined ? '' : $(b.owner_payout_cents)}</td>
                  </tr>))}</tbody>
              </table>
            </div>
          ) : <p className="small muted">No booking of this car ended in {monthName(month)}.</p>}
          {c.invoices.length > 0 && <p className="small" data-testid="oe-invoices">Billed to you for this car: {c.invoices.map((i, n) => <span key={i.invoice_number}>{n ? ', ' : ''}<Link prefetch={false} className="link" href={`/owner/invoices/${encodeURIComponent(i.invoice_number)}`}>{i.invoice_number}</Link> {$(i.fees_cents)}</span>)}.</p>}
        </section>
      ))}
    </>
  );
}
