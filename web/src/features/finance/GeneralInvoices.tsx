import Link from '@/components/Link';
import { door } from '@/server/door';
import { Act } from '@/features/admin/Act';
import { $, Card, Table, d } from '@/features/admin/ui';
import { RecordPayment } from '@/features/partner-invoices/RecordPayment';
import { METHODS, STATE_WORDS } from '@/features/partner-invoices/model';
import { CopyLink } from '@/features/portal/CopyLink';
import { siteUrl } from '@/lib/site';
import { PhoneTop, PhoneWork } from '@/features/phone/Work';
import { statePill } from '@/features/money/phone-money';
import { InvoiceBuilder, type GeneralInvoiceIn } from './InvoiceBuilder';

// REQ-978 (the co-owner doc 2 edit 25): invoices to anyone on Finance > Invoices (Admin and the Finance role). The list with what
// is owed, one invoice with its PDF, its pay link (pay by card on /pay/invoice/<token>), Send by email, Record money
// received, Void; the builder. Built on the partner invoice system (0547), so payments, the PDF and void work the same.
type L = { rows: Array<Record<string, unknown>>; totals: { invoiced_cents: number; received_cents: number; outstanding_cents: number; overdue: number } };
type One = GeneralInvoiceIn & { id: string; invoice_number: string | null; status: string; state: string; total_cents: number; paid_cents: number; balance_cents: number; sent_to: string | null; sends: number;
  view_token: string; cards_on: boolean; payments: Array<{ id: string; method: string; amount_cents: number; received_on: string; reference: string | null; voided_at: string | null }> };

export async function GeneralInvoices({ userId, aal, base, sp }: { userId: string; aal?: 'aal1' | 'aal2' | null; base: string; sp: Record<string, string | undefined> }) {
  const filter = { booking: sp.booking ?? '', claim: sp.claim ?? '', vehicle_id: sp.car ?? '', owner_id: sp.owner ?? '' };
  // from a booking or a claim: who it is for is filled in (7448)
  const fresh = sp.new === '1' && !sp.invoice;
  const [l, cars, one, who] = await Promise.all([door<L>(userId, 'ops_read', 'invoices', filter, aal),
    door<Array<{ id: string; name: string }>>(userId, 'ops_read', 'profit_cars', {}, aal).catch(() => []),
    sp.invoice ? door<One>(userId, 'ops_read', 'invoices', { id: sp.invoice }, aal).catch(() => null) : null,
    fresh && (sp.booking || sp.claim || sp.owner) ? door<GeneralInvoiceIn>(userId, 'ops_read', 'invoices', { prefill: { booking: sp.booking, claim: sp.claim, owner: sp.owner } }, aal).catch(() => null) : null]);
  const refresh = [base.split('?')[0]!];
  const link = (q: string) => `${base}${base.includes('?') ? '&' : '?'}${q}`;
  const about = [['booking', sp.booking], ['claim', sp.claim], ['car', sp.car && (cars.find((c) => c.id === sp.car)?.name ?? 'this car')], ['owner', sp.owner && 'this owner']].filter(([, v]) => v);
  const forWords = about.map(([k, v]) => (k === 'booking' || k === 'claim' ? `${k} ${v}` : v)).join(', ');
  const keep = ['booking', 'claim', 'car', 'owner'].filter((k) => sp[k]).map((k) => `&${k}=${encodeURIComponent(sp[k]!)}`).join('');
  const payUrl = one?.invoice_number && one.status === 'sent' ? `${siteUrl()}/pay/invoice/${one.view_token}` : null;
  return (
    <div className="stack" data-testid="general-invoices">
      {!one && !fresh && <PhoneTop lead={l.totals.outstanding_cents ? `${$(l.totals.outstanding_cents)} owed` : 'Nothing is owed'} day={about.length ? `For ${forWords}` : 'Invoices to anyone'}
        act={<Link prefetch={false} className="btn btn--primary btn--sm" href={link(`new=1${keep}`)} data-testid="gi-new-open">New invoice</Link>} menu={about.length ? [{ label: 'Show all invoices', href: base, icon: 'list' }] : undefined}
        figures={[{ key: 'in', icon: 'file', value: $(l.totals.invoiced_cents), label: 'Invoiced' }, { key: 'got', icon: 'wallet', value: $(l.totals.received_cents), label: 'Received' }, ...(l.totals.overdue ? [{ key: 'late', icon: 'clock', value: l.totals.overdue, label: 'Overdue', urgent: true }] : [])]}>
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--s-3)' }}>
      <p className="small">{about.length ? <>For {forWords} (<Link prefetch={false} className="link" href={base}>show all</Link>)</> : 'Invoices to anyone'}: invoiced {$(l.totals.invoiced_cents)} · received {$(l.totals.received_cents)} · <b>outstanding {$(l.totals.outstanding_cents)}</b>{l.totals.overdue ? ` · ${l.totals.overdue} overdue` : ''}</p>
      <Link prefetch={false} className="btn btn--primary btn--sm" href={link(`new=1${keep}`)} data-testid="gi-new-open">New invoice</Link></div></PhoneTop>}
      {one ? <Card title={`Invoice ${one.invoice_number ?? '(draft)'} · ${one.to_name ?? ''}`} testId="gi-one">
        <p>{STATE_WORDS[one.state] ?? one.state} · total {$(one.total_cents)} ·{one.deposit_cents ? ` deposit taken off ${$(one.deposit_cents)} ·` : ''} received {$(one.status === 'draft' ? 0 : one.paid_cents - (one.deposit_cents ?? 0))} · balance <b>{$(one.balance_cents)}</b>{one.sent_to ? ` · emailed to ${one.sent_to} (${one.sends}x)` : ''}</p>
        {one.status === 'draft' && <p className="small muted" data-testid="gi-draft-note">Nothing is sent yet. They see it only after you send it or get its link.</p>}
        {payUrl && <p className="small" data-testid="gi-pay-url">Pay link (send by text or email): <a className="link" href={payUrl} target="_blank" rel="noreferrer">{payUrl}</a> <CopyLink url={payUrl} label="Copy the link" testId="gi-copy" resetMs={3000} />{one.cards_on ? '' : ' (card payments are off: the page shows e-Transfer and cheque)'}</p>}
        <div className="row">
          { }
          <a className="btn btn--ghost btn--sm" href={`/api/staff/partner-invoice?id=${one.id}`} target="_blank" rel="noreferrer">PDF</a>
          {one.status === 'sent' && <Act ops action="invoice_send" payload={{ id: one.id }} label="Send by email" refresh={refresh} done="Sent." fields={[{ name: 'to', label: 'To', type: 'email', value: one.to_email ?? '', required: true }]} />}
          {one.status === 'sent' && <RecordPayment id={one.id} balanceCents={one.balance_cents} refresh={refresh} />}
          {one.status !== 'void' && <Act ops action="partner_invoice_void" payload={{ id: one.id }} label="Void" variant="danger" refresh={refresh} done="Void." fields={[{ name: 'reason', label: 'Why', required: true }]} />}
        </div>
        {one.payments.length > 0 && <Table list="general-invoice-payments" rows={one.payments as unknown as Array<Record<string, unknown>>} cols={[{ key: 'received_on', label: 'Received', render: (r) => d(r.received_on) },
          { key: 'method', label: 'How', render: (r) => (r.method === 'card' ? 'Card' : r.method === 'deposit' ? 'From the deposit' : METHODS.find(([k]) => k === r.method)?.[1] ?? String(r.method)) }, { key: 'amount_cents', label: 'Amount', num: true, render: (r) => $(r.amount_cents) },
          { key: 'reference', label: 'Reference' }, { key: 'voided_at', label: '', render: (r) => (r.voided_at ? 'Voided' : r.method === 'card' ? '' : <Act ops action="partner_invoice_pay" payload={{ id: one.id, void_payment: r.id }} label="Void" confirm={r.method === 'deposit' ? 'Put this money back on the deposit?' : 'Void this payment?'} refresh={refresh} />) }]} />}
        {one.status === 'draft' && <InvoiceBuilder inv={one} base={base} cars={cars} />}
        <p><Link prefetch={false} className="link" href={base}>All invoices</Link></p>
      </Card> : fresh ? <Card title="New invoice" testId="gi-new"><InvoiceBuilder base={base} cars={cars} preset={{ ...(who ?? {}), booking: sp.booking, claim: sp.claim, vehicle_id: sp.car, owner_id: sp.owner }} />
        <p><Link prefetch={false} className="link" href={`${base}${keep}`}>All invoices</Link></p></Card> : null}
      {!one && !fresh && <PhoneWork empty={{ icon: 'file', title: 'No invoices yet' }} rows={l.rows.map((r) => ({ id: String(r.id), icon: 'file', href: link(`invoice=${String(r.id)}`), title: String(r.to_name ?? 'No name yet'), sub: [r.invoice_number ?? 'Draft', r.booking_number, r.claim_number ? `claim ${String(r.claim_number)}` : null].filter(Boolean).join(' \u00b7 '), right: $(Number(r.balance_cents) || r.total_cents), rightSub: Number(r.balance_cents) ? 'owed' : 'total', urgent: r.state === 'overdue',
        pills: [statePill(r.state, STATE_WORDS[String(r.state)]), ...(r.due_on ? [{ label: `Due ${d(r.due_on)}` }] : [])] }))}>
      <Card title="Invoices to anyone"><Table list="general-invoices" rows={l.rows} empty="No invoices yet." cols={[
        { key: 'invoice_number', label: 'Invoice', render: (r) => <Link prefetch={false} className="link" href={link(`invoice=${String(r.id)}`)}>{String(r.invoice_number ?? 'Draft')}</Link> },
        { key: 'to_name', label: 'For' }, { key: 'booking_number', label: 'Booking' }, { key: 'claim_number', label: 'Claim' },
        { key: 'state', label: 'Status', render: (r) => STATE_WORDS[String(r.state)] ?? String(r.state) }, { key: 'due_on', label: 'Due', render: (r) => d(r.due_on) },
        { key: 'total_cents', label: 'Total', num: true, render: (r) => $(r.total_cents) }, { key: 'balance_cents', label: 'Outstanding', num: true, render: (r) => $(r.balance_cents) }]} /></Card></PhoneWork>}
    </div>
  );
}
