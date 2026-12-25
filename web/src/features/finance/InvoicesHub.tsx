import Link from '@/components/Link';
import { Badge, Table, d } from '@/features/admin/ui';
import { money } from '@/lib/format';
import { PhoneFold } from '@/features/phone/Phone';
import { PhoneWork } from '@/features/phone/Work';
import { statePill } from '@/features/money/phone-money';
import { INVOICE_BADGE, OPEN_INVOICE, statusText } from '@/features/owner-billing/shared';
import { BookingInvoiceGo } from './BookingInvoiceGo';

type R = Record<string, unknown>;
const usd = (v: unknown) => money(Number(v ?? 0), { cents: true });

// REQ-586 (Dec 4): "finance hub with on-the-fly invoices". One Invoices tab on Finance for all three kinds: booking (the
// renter's invoice lives on the booking page), owner and insurer. It lists and links to the existing pages; it replaces none.
// Admin gets the create links; the Finance role gets the lists (owner invoices are read only there, insurer invoices are Admin's).
export function InvoicesHub({ owner, insurer, bookingBase, admin }: { owner: R[]; insurer: R[] | null; bookingBase: string; admin: boolean }) {
  const openOwner = owner.filter((r) => OPEN_INVOICE.includes(String(r.status)));
  const ownerHome = admin ? '/admin/owner-money?tab=invoices' : '/staff/owner-money?tab=invoices';
  return (
    <div className="stack">
      <PhoneFold title="Booking invoices" hint="Open one by booking number" icon="key"><section className="pt-card stack" aria-label="Booking invoices">
        <h2 className="h3">Booking invoices</h2>
        <p className="small muted">A renter&apos;s invoice is on their booking: every line, the HST and what is paid. Open it by booking number. To take a payment for it, use Record a payment.</p>
        <BookingInvoiceGo bookingBase={bookingBase} />
      </section></PhoneFold>
      <PhoneFold title="Owner invoices" hint={`${openOwner.length} open of ${owner.length} latest`} icon="user"><section className="pt-card stack" aria-label="Owner invoices" data-testid="invoices-owner">
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--s-2)' }}>
          <h2 className="h3">Owner invoices <span className="small muted">{openOwner.length} open of {owner.length}</span></h2>
          <span className="row" style={{ gap: 'var(--s-2)' }}>
            <Link prefetch={false} className="btn btn--ghost btn--sm" href={ownerHome}>All owner invoices</Link>
            {admin && <Link prefetch={false} className="btn btn--primary btn--sm" href="/admin/invoices/new" data-testid="invoices-new-owner">New owner invoice</Link>}
          </span>
        </div>
        <PhoneWork empty={{ icon: 'file', title: 'No owner invoices yet' }} rows={owner.slice(0, 15).map((r) => ({ id: String(r.id ?? r.invoice_number), name: String(r.owner_name ?? 'Owner'), title: String(r.owner_name ?? 'Owner'), sub: `${String(r.invoice_number ?? 'draft')} \u00b7 ${d(r.billing_date)}`, href: admin && r.invoice_number ? `/admin/invoices/${String(r.invoice_number)}` : null, right: usd(Number(r.balance_cents) || r.total_cents), rightSub: Number(r.balance_cents) ? 'owed' : 'total', pills: [statePill(r.status, statusText(String(r.status)))],
          act: admin ? undefined : <a className="btn btn--ghost btn--sm" href={`/files/owner_invoice/${String(r.id)}`}>PDF</a> }))}>
        <Table<R> list="owner-invoices" rows={owner.slice(0, 15)} empty="No owner invoices yet." cols={[
          { key: 'invoice_number', label: 'Invoice', render: (r) => admin ? <Link prefetch={false} className="link" href={`/admin/invoices/${String(r.invoice_number)}`}>{String(r.invoice_number)}</Link> : <a className="link" href={`/files/owner_invoice/${String(r.id)}`} target="_blank" rel="noopener">{String(r.invoice_number ?? 'draft')}</a> },
          { key: 'owner_name', label: 'Owner' }, { key: 'status', label: 'Status', render: (r) => <Badge s={INVOICE_BADGE[String(r.status)] ?? String(r.status)}>{statusText(String(r.status))}</Badge> },
          { key: 'total_cents', label: 'Total', num: true, render: (r) => usd(r.total_cents) }, { key: 'balance_cents', label: 'Balance', num: true, render: (r) => usd(r.balance_cents) },
          { key: 'billing_date', label: 'Billed', render: (r) => d(r.billing_date) }]} /></PhoneWork>
      </section></PhoneFold>
      <PhoneFold title="Insurer invoices" hint={insurer === null ? 'Managed by an Admin' : `${insurer.length} latest`} icon="shield"><section className="pt-card stack" aria-label="Insurer invoices" data-testid="invoices-insurer">
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--s-2)' }}>
          <h2 className="h3">Insurer invoices</h2>
          {admin && <Link prefetch={false} className="btn btn--ghost btn--sm" href="/admin/insurers?tab=invoices">All insurer invoices</Link>}
        </div>
        {insurer === null ? <p className="small muted">Insurer invoices are managed by an Admin.</p> : (<>
          <p className="small muted">An insurer invoice is drafted from a booking billed to an insurer: open that booking and choose Draft insurer invoice. Send, payment and write-off are on the Insurers page.</p>
          <PhoneWork empty={{ icon: 'file', title: 'No insurer invoices yet' }} rows={insurer.slice(0, 15).map((r) => ({ id: String(r.id), icon: 'file', title: String(r.insurer_name ?? 'Insurer'), sub: `${String(r.invoice_number)} \u00b7 ${String(r.booking_number)}`, href: `${bookingBase}/${String(r.booking_number)}`, right: usd(Number(r.balance_cents) || r.total_cents), rightSub: Number(r.balance_cents) ? 'owed' : 'total', pills: [statePill(r.status)],
            act: <a className="btn btn--ghost btn--sm" href={`/files/insurer_invoice/${String(r.id)}`}>PDF</a> }))}>
          <Table<R> list="insurer-invoices" rows={insurer.slice(0, 15)} empty="No insurer invoices yet." cols={[
            { key: 'invoice_number', label: 'Invoice', render: (r) => <a className="link" href={`/files/insurer_invoice/${String(r.id)}`}>{String(r.invoice_number)}</a> },
            { key: 'insurer_name', label: 'Insurer' }, { key: 'booking_number', label: 'Booking', render: (r) => <Link prefetch={false} className="link" href={`${bookingBase}/${String(r.booking_number)}`}>{String(r.booking_number)}</Link> },
            { key: 'status', label: 'Status', render: (r) => <Badge s={String(r.status)} /> }, { key: 'total_cents', label: 'Total', num: true, render: (r) => usd(r.total_cents) }, { key: 'balance_cents', label: 'Balance', num: true, render: (r) => usd(r.balance_cents) }]} /></PhoneWork>
        </>)}
      </section></PhoneFold>
    </div>
  );
}
