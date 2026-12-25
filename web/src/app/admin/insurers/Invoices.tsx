import { listOrder } from '@/server/list-sorts';
import type { AdminPage } from '@/server/admin/api';
import { ListFilters } from '@/features/list-filters/ListFilters';
import { Act } from '@/features/admin/Act';
import { statePill } from '@/features/money/phone-money';
import { PhoneTop, PhoneWork } from '@/features/phone/Work';
import { bookingPics } from '@/server/car-pics';
import { $, Badge, BookingLink, PageHead, Table, Tiles, t, d } from '@/features/admin/ui';

type R = Record<string, unknown>;
// days since a time (outside the component: the clock is read when the page is drawn on the server)
const days = (iso: unknown) => typeof iso === 'string' ? Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000) : null;

// Money > Insurers > Invoices (03-admin.md section 7.4; r27: a tab of Insurers, /admin/insurer-invoices redirects): drafted
// from a booking, sent, paid or written off.
export async function InsurerInvoices({ ctx: { list }, sp }: { ctx: AdminPage; sp: Record<string, string | undefined> }) {
  const { rows } = await list('insurer_invoices', { eq: sp.status ? { status: sp.status } : {}, ...(await listOrder(sp.sort, 'insurer-invoices')), limit: 200 });
  const R = ['/admin/insurers'];
  const pdf = (r: R) => <a className="btn btn--ghost btn--sm" href={`/files/insurer_invoice/${String(r.id)}`} data-testid="insurer-invoice-pdf">PDF</a>;
  const email = (r: R) => ['draft', 'sent', 'part_paid'].includes(String(r.status)) && <Act ops action="insurer_invoice_email" payload={{ id: r.id }} label={r.status === 'draft' ? 'Send by email' : 'Email again'} variant={r.status === 'draft' ? 'primary' : 'ghost'} testId="insurer-invoice-email"
          confirm={`Email invoice ${String(r.invoice_number)} to the adjuster's email on the booking (else ${String(r.insurer_name ?? 'the insurer')}'s billing email) with a link to the PDF (valid 7 days).${r.status === 'draft' ? ' The invoice is marked sent.' : ''}`} refresh={R} done="Queued to send." />;
  const sentBy = (r: R) => r.status === 'draft' && <Act action="insurer_invoice_send" payload={{ id: r.id }} label="Mark sent (no email)" confirm="Record the invoice as sent without an email from here (sent another way)." refresh={R} />;
  const paid = (r: R) => ['sent', 'part_paid'].includes(String(r.status)) && <Act action="insurer_payment" payload={{ id: r.id }} label="Record payment" refresh={R} fields={[{ name: 'amount_cents', label: 'Amount received', type: 'money', required: true, value: r.balance_cents }, { name: 'method', label: 'Method', type: 'select', required: true, value: 'bank_transfer', options: [['bank_transfer', 'Bank transfer'], ['cheque', 'Cheque'], ['e_transfer', 'e-Transfer']] }, { name: 'reference', label: 'Reference' }, { name: 'paid_at', label: 'Received', type: 'datetime', value: new Date().toISOString() }]} />;
  const writeOff = (r: R) => ['sent', 'part_paid'].includes(String(r.status)) && <Act action="insurer_write_off" payload={{ id: r.id }} label="Write off" variant="danger" fields={[{ name: 'reason', label: 'Reason', required: true }]} refresh={R} />;
  const acts = (r: R) => <>{pdf(r)}{email(r)}{sentBy(r)}{paid(r)}{writeOff(r)}</>;
  const pics = await bookingPics(rows.map((r) => r.booking_number as string | null));
  const owed = rows.filter((r) => ['sent', 'part_paid'].includes(String(r.status))), old = owed.filter((r) => (days(r.sent_at) ?? 0) > 30).length, drafts = rows.filter((r) => r.status === 'draft').length;
  return (<>
    <PhoneTop lead={owed.length ? `${$(owed.reduce((n, r) => n + Number(r.balance_cents ?? 0), 0))} owed` : 'Nothing is owed'} day={owed.length ? 'Sent to insurers and not paid' : undefined} figures={[{ key: 'draft', icon: 'file', value: drafts, label: 'Drafts to send', urgent: drafts > 0, href: '/admin/insurers?tab=invoices&status=draft' }, { key: 'old', icon: 'clock', value: old, label: 'Out over 30 days', urgent: old > 0, href: '/admin/insurers?tab=invoices&status=sent' }]}>
    <PageHead title="Insurer invoices" purpose="Draft one from a booking billed to an insurer: the booking page, Draft insurer invoice." />
    <Tiles items={[{ k: 'Outstanding', v: $(rows.filter((r) => ['sent', 'part_paid'].includes(String(r.status))).reduce((n, r) => n + Number(r.balance_cents ?? 0), 0)), sub: 'sent and not paid' },
      { k: 'Drafts to send', v: String(rows.filter((r) => r.status === 'draft').length), href: '/admin/insurers?tab=invoices&status=draft', warn: rows.some((r) => r.status === 'draft') },
      { k: 'Out over 30 days', v: String(rows.filter((r) => ['sent', 'part_paid'].includes(String(r.status)) && (days(r.sent_at) ?? 0) > 30).length), warn: rows.some((r) => ['sent', 'part_paid'].includes(String(r.status)) && (days(r.sent_at) ?? 0) > 30) },
      { k: 'Paid', v: String(rows.filter((r) => r.status === 'paid').length) }]} /></PhoneTop>
    <ListFilters id="admin-insurers-invoices-status" base="/admin/insurers?tab=invoices" sp={sp} chips={{ name: 'status', label: 'Status', value: sp.status ?? '', options: [['', 'All'], ['draft', 'Draft'], ['sent', 'Sent'], ['part_paid', 'Part paid'], ['paid', 'Paid']] }} />
    <PhoneWork testId="insurer-invoices" empty={{ icon: 'file', title: 'No insurer invoices yet' }} rows={rows.map((r) => { const out = ['sent', 'part_paid'].includes(String(r.status)) ? days(r.sent_at) : null, late = (out ?? 0) > 30; return { id: String(r.id), href: r.booking_number ? `/admin/bookings/${encodeURIComponent(String(r.booking_number))}` : null, title: String(r.insurer_name ?? 'Insurer'), sub: [r.invoice_number, r.booking_number, r.claim_number ? `Claim ${String(r.claim_number)}` : null].filter(Boolean).join(' \u00b7 '), pic: pics[String(r.booking_number)] ?? null, urgent: late,
      note: `${d(r.period_start)} to ${d(r.period_end)}`, right: $(out === null ? r.total_cents : r.balance_cents), rightSub: out === null ? 'total' : 'owed',
      pills: [statePill(r.status), ...(out === null ? [] : [{ label: `${out} days out`, tone: late ? 'red' as const : 'grey' as const }]), ...(Number(r.paid_cents) && r.status !== 'paid' ? [{ label: `${$(r.paid_cents)} paid` }] : [])], act: r.status === 'draft' ? email(r) : out === null ? pdf(r) : paid(r), more: r.status === 'draft' ? <>{sentBy(r)}{pdf(r)}</> : out === null ? undefined : <>{email(r)}{pdf(r)}{writeOff(r)}</> }; })}>
    <Table<R> list="insurer-invoices" testId="insurer-invoices" rows={rows} empty="No insurer invoices yet." cols={[{ key: 'invoice_number', label: 'Invoice' }, { key: 'insurer_name', label: 'Insurer' }, { key: 'claim_number', label: 'Claim' }, { key: 'booking_number', label: 'Booking', render: (r) => <BookingLink n={r.booking_number} /> },
      { key: 'period', label: 'Period', render: (r) => `${d(r.period_start)} to ${d(r.period_end)}` }, { key: 'amount_cents', label: 'Amount', num: true, render: (r) => $(r.amount_cents) }, { key: 'hst_cents', label: 'HST', num: true, render: (r) => $(r.hst_cents) }, { key: 'total_cents', label: 'Total', num: true, render: (r) => $(r.total_cents) },
      { key: 'paid_cents', label: 'Paid', num: true, render: (r) => $(r.paid_cents) }, { key: 'balance_cents', label: 'Balance', num: true, render: (r) => $(r.balance_cents) }, { key: 'status', label: 'Status', render: (r) => <Badge s={String(r.status)} /> },
      { key: 'sent_at', label: 'Sent', render: (r) => t(r.sent_at) }, { key: 'out', label: 'Days out', num: true, render: (r) => ['sent', 'part_paid'].includes(String(r.status)) ? days(r.sent_at) : null },
      { key: 'act', label: 'Actions', render: (r) => <span className="adm-actions">{acts(r)}</span> }]} /></PhoneWork>
  </>);
}
