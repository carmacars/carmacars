import { newestFirst } from '@/lib/sort';
import { GuideMeLink } from '@/features/guide-me/GuideMeLink';
import Link from '@/components/Link';
import { Badge, Card, PageHead, Table, Tabs, d, t } from '@/features/admin/ui';
import { stageWords, sweepDays, type ListRow, type ReviewList as Data } from './model';
import { CheckTools } from './CheckTools';
import { CarBar, CarItems } from '@/components/portal-ui/SortedList';

// The deposit reviews (release 35 part RR, migration 1010): Fleet's list (returns to check), Finance's (to double-check),
// the sweep (every plate returned since the last sweep and every booking still inside the toll and ticket window, with the
// toll operator and every ticket place one tap away), and the reviews done in the last 30 days. The same page in the Admin
// portal and the Fleet and Finance staff portals.
export function ReviewList({ d: v, base, bookingBase, reads = true }: { d: Data; base: string; bookingBase: string; reads?: boolean }) {
  const href = (n: string) => `${bookingBase}/${encodeURIComponent(n)}/deposit-review`;
  const portal = base.startsWith('/admin') ? '/admin' : '/staff';
  const views: Array<[string, string]> = [[`${base}?view=open`, 'Open'], [`${base}?view=fleet`, 'Fleet to check'], [`${base}?view=finance`, 'Finance to double-check'],
    [`${base}?view=sweep`, 'This sweep'], [`${base}?view=done`, 'Done (30 days)']];
  return (
    <>
      <PageHead title="Deposit reviews" purpose={`Fleet checks each return, then Finance double-checks. The sweep is ${sweepDays(v.sweep_days)}.`} />
      <p className="gm-links"><GuideMeLink flow="return-deposit" label="Guide me through a deposit review" /></p>
      <Tabs items={views} current={`${base}?view=${v.view}`} label="Deposit reviews" />
      {v.view === 'sweep' ? (
        <div className="stack">
          <Card title="Where to check" testId="dr-sweep-links">
            <p className="small" data-testid="dr-sweep-when">{v.next_sweep_on ? <><b>Next check: {d(v.next_sweep_on)}.</b> </> : null}{v.last_sweep ? `Last sweep ${d(v.last_sweep.run_on)}: ${v.last_sweep.cars} ${v.last_sweep.cars === 1 ? 'car' : 'cars'}.` : 'No sweep yet.'} Search each plate below for its dates, then record what you found on each booking&apos;s review.</p>
            <CheckTools rin={v.rin} tollUrl={v.toll_url} places={v.places} readHref={reads ? `${portal}/tolls/read` : null} settingsHref={portal === '/admin' ? '/admin/settings/program' : null} />
          </Card>
          <Card title="Plates to check" testId="dr-sweep">
            {(v.sweep ?? []).length === 0 ? <p className="pt-empty">Nothing to check: no returns since the last sweep and nothing inside the toll and ticket window.</p> : (
              <><CarBar rows={v.sweep ?? []} /><ul className="stack" style={{ listStyle: 'none', padding: 0 }}>
                {/* order: the deposits to look at, as the check gives them */ <CarItems rows={v.sweep ?? []}>{(p) => (
                  <li key={p.plate} data-testid={`dr-plate-${p.plate}`}><b>{p.plate}</b> <span className="muted small">{p.vehicle}</span>
                    <ul className="small">{newestFirst(p.bookings, 'returned_at').map((b) => <li key={b.booking_number}><Link prefetch={false} className="link" href={b.stage ? href(b.booking_number) : `${portal}/bookings/${b.booking_number}`}>{b.booking_number}</Link> back {t(b.returned_at)}{b.new ? ' · new since the last sweep' : ''}{b.in_window ? ' · inside the toll and ticket window' : ''} · {b.stage === 'done' ? 'review done' : b.stage === 'finance' ? 'Finance to double-check' : b.stage ? 'Fleet to check' : 'no deposit review'}</li>)}</ul>
                  </li>)}</CarItems>}
              </ul></>)}
          </Card>
        </div>
      ) : (
        <div data-guide="dr-list"><Table<ListRow & Record<string, unknown>> list="deposit-reviews" order="To do: the longest waiting first" testId="dr-list" rows={v.rows as Array<ListRow & Record<string, unknown>>} rowKey={(r) => r.booking_number} empty="Nothing waiting." cols={[
          { key: 'booking_number', label: 'Booking', render: (r) => <Link prefetch={false} className="link" href={href(r.booking_number)}>{r.booking_number}</Link> },
          { key: 'plate', label: 'Car', render: (r) => `${r.plate ?? ''} ${r.vehicle}`.trim() },
          { key: 'renter', label: 'Renter' },
          { key: 'returned_at', label: 'Back', render: (r) => t(r.returned_at) },
          { key: 'state', label: 'Review', className: 'wrap', render: (r) => <span className="small">{stageWords(r.state)}</span> },
          { key: 'in_window', label: 'Toll window', render: (r) => (r.in_window ? 'open' : 'closed') },
          { key: 'deposit_status', label: 'Deposit', render: (r) => (r.deposit_status ? <Badge s={r.deposit_status} /> : '') }]} /></div>
      )}
    </>
  );
}
