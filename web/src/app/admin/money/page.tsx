import { listOrder } from '@/server/list-sorts';
import { pageMeta } from '@/features/seo/meta';
import { ListFilters } from '@/features/list-filters/ListFilters';
import { page } from '@/server/admin/api';
import { Act } from '@/features/admin/Act';
import Link from '@/components/Link';
import { $, Badge, BookingLink, PageHead, Table, t, d } from '@/features/admin/ui';
import { KIND_LABEL, METHOD_LABEL, PURPOSE_LABEL, cardLabel, friendly, ledgerFilters, torontoToday, type Ledger } from '@/features/money/ledger';
import { depositRows, disputeRows, faces, paymentRows, refundRows } from '@/features/money/phone-money';
import { PhoneTop, PhoneWork } from '@/features/phone/Work';
import { money } from '@/lib/format';
import { door } from '@/server/door';
import { PaymentsView } from '@/features/money/PaymentsView';
import { tabOf } from '@/features/admin/hubs';
import { Reconciliation } from '@/features/money/Reconciliation';
import { CountdownTable } from '@/features/deposit-review/Countdowns';
import type { Countdowns } from '@/features/deposit-review/model';
import { TipsReport, type TipsReportData } from '@/features/money/TipsCard';
import { GiftCardsAdmin, type GiftAdminData } from '@/features/gift-cards/GiftCardsAdmin';
import type { GiftCardRow } from '@/features/gift-cards/model';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Payments', path: '/admin/money', noindex: true, description: 'Payments by day, every payment, refunds, deposits, disputes and the processor payouts.' });
type R = Record<string, unknown>;
const REFUND_REASON: Record<string, string> = { cancellation: 'Cancelled by the renter', carmacars_cancelled: 'Cancelled by CarmaCars', driver_not_verifiable: 'Driver could not be verified',
  pricing_error: 'Pricing error', breakdown_unused_days: 'Breakdown: days not used', goodwill: 'Goodwill', duplicate: 'Charged twice', other: 'Other' };

const TABS = ['day', 'countdowns', 'payments', 'refunds', 'deposits', 'disputes', 'reconciliation', 'tips', 'gift'] as const;

// Money > Payments (03-admin.md section 11; r27: Payments by day and Reconciliation are tabs here, the owner's "We need
// less pages not more"): the day's money by method, every payment, refunds with approval limits, deposits, disputes, and
// the processor payouts. The tab row is the page group's (features/admin/hubs.ts); /admin/payments and
// /admin/reconciliation redirect to their tabs.
export default async function Money({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ list, read, user }, sp] = await Promise.all([page('/admin/money'), searchParams]);
  const tab = tabOf(TABS, sp.tab);
  if (tab === 'day') {
    const l = await door<Ledger>(user.id, 'ops_read', 'payments_ledger', ledgerFilters(sp, torontoToday()));
    return <PaymentsView l={l} base="/admin/money?tab=day" bookingBase="/admin/bookings" />;
  }
  // r35 part RR (1010): the time left on each deposit hold, deposit return and plan payment
  // r48 part 2 (3053): every tip, who got what, and CarmaCars' share (company revenue, never the owners')
  if (tab === 'tips') {
    const r = await door<TipsReportData>(user.id, 'admin_read', 'tips_report', { from: sp.from, to: sp.to });
    return <TipsReport r={r} bookingBase="/admin/bookings" />;
  }
  // r49 (3600): gift cards, gifted rentals and vouchers, with the liability outstanding
  if (tab === 'gift') {
    const [g, h] = await Promise.all([door<GiftAdminData>(user.id, 'ops_read', 'gift_cards', { q: sp.q, status: sp.status }),
      sp.card && /^[0-9a-f-]{36}$/.test(sp.card) ? door<GiftCardRow & { history: NonNullable<GiftCardRow['history']> }>(user.id, 'ops_read', 'gift_card_history', { id: sp.card }).catch(() => null) : Promise.resolve(null)]);
    return <GiftCardsAdmin data={g} base="/admin/money?tab=gift" history={h} sp={sp} />;
  }
  if (tab === 'countdowns') {
    const c = await door<Countdowns>(user.id, 'ops_read', 'finance_countdowns', { sort: sp.sort });
    return <><PageHead title="Countdowns" purpose="Red within 24 hours or late, amber within 48." />
      <CountdownTable c={c} base="/admin/money?tab=countdowns" bookingBase="/admin/bookings" /></>;
  }
  if (tab === 'reconciliation') return <Reconciliation read={read} userId={user.id} month={sp.month} base="/admin/money" purpose="Each processor payout against the payments it holds. Match what is left over to a payment." />;
  if (tab === 'refunds') {
    const { rows } = await list('refunds', { eq: sp.status ? { status: sp.status } : {}, ...(await listOrder(sp.sort, 'refunds')), limit: 200 });
    const face = await faces(user.id, rows);
    const act = (r: R) => r.status === 'pending_approval' ? <span className="adm-actions"><Act action="refund_approve" payload={{ id: r.id }} label="Approve" variant="primary" refresh={['/admin/money']} /><Act action="refund_reject" payload={{ id: r.id }} label="Reject" fields={[{ name: 'reason', label: 'Reason', required: true }]} refresh={['/admin/money']} /></span>
          : ['approved', 'processing', 'failed'].includes(String(r.status)) ? <Act ops action="refund_issue" payload={{ id: r.id }} label={r.status === 'failed' ? 'Issue again' : 'Issue the refund'} variant="primary" testId="refund-issue"
              confirm={`Send ${$(r.amount_cents)} back to the card it was paid with. It is sent once, even if you press twice.`} refresh={['/admin/money']} done="Refund sent." /> : null;
    return (<><PageHead title="Refunds" />
      <ListFilters id="admin-money-status" base="/admin/money?tab=refunds" sp={sp} chips={{ name: 'status', label: 'Status', value: sp.status ?? '', options: [['', 'All'], ['pending_approval', 'Waiting for approval'], ['approved', 'Approved'], ['paid', 'Paid'], ['failed', 'Failed']] }} />
      <p className="small muted">Approval is checked against your limit and the second-approver rule. <Link prefetch={false} className="link" href="/admin/money?tab=day">By day</Link> lists the refunds with the policy maths.</p>
      <PhoneWork testId="refunds" empty={{ icon: 'swap', title: 'No refunds' }} rows={refundRows(rows, { face, why: REFUND_REASON, act, href: (n) => `/admin/bookings/${encodeURIComponent(n)}` })}>
      <Table<R> list="refunds" testId="refunds" rows={rows} empty="No refunds waiting for approval." cols={[{ key: 'created_at', label: 'Requested', render: (r) => t(r.created_at) }, { key: 'booking_number', label: 'Booking', render: (r) => <BookingLink n={r.booking_number} /> }, { key: 'reason', label: 'Reason', render: (r) => friendly(REFUND_REASON, r.reason) },
        { key: 'refund_bps', label: '%', num: true, render: (r) => r.refund_bps !== null ? `${Number(r.refund_bps) / 100}%` : '' }, { key: 'amount_cents', label: 'Amount', num: true, render: (r) => $(r.amount_cents) }, { key: 'status', label: 'Status', render: (r) => <Badge s={String(r.status)} /> },
        { key: 'due_by', label: 'Due by', render: (r) => d(r.due_by) }, { key: 'paid_at', label: 'Paid', render: (r) => t(r.paid_at) }, { key: 'note', label: 'Note', className: 'wrap' },
        { key: 'act', label: 'Decide', render: (r) => act(r) }]} /></PhoneWork></>);
  }
  if (tab === 'deposits') {
    const { rows } = await list('deposits', { ...(await listOrder(sp.sort, 'deposits')), limit: 200 });
    const face = await faces(user.id, rows), held = rows.filter((r) => r.status === 'held').reduce((n, r) => n + Number(r.amount_cents ?? 0), 0);
    return (<><PageHead title="Deposits" />
      <PhoneTop lead={held ? `${money(held)} held` : 'No deposit is held'} day={`${rows.filter((r) => r.status === 'held').length} of ${rows.length} deposits`}>{null}</PhoneTop><PhoneWork testId="deposits" empty={{ icon: 'shield', title: 'No deposits held or due' }} rows={depositRows(rows, { face, href: (n) => `/admin/bookings/${encodeURIComponent(n)}` })}>
      <Table<R> list="deposits" testId="deposits" rows={rows} empty="No deposits held or due." cols={[{ key: 'booking_number', label: 'Booking', render: (r) => <BookingLink n={r.booking_number} /> }, { key: 'amount_cents', label: 'Amount', num: true, render: (r) => $(r.amount_cents) }, { key: 'method', label: 'Method', render: (r) => friendly(METHOD_LABEL, r.paid_method ?? r.method) }, { key: 'status', label: 'Status', render: (r) => <Badge s={String(r.status)} /> },
        { key: 'hold_expires_at', label: 'Hold expires', render: (r) => t(r.hold_expires_at) }, { key: 'applied_cents', label: 'Applied', num: true, render: (r) => $(r.applied_cents) }, { key: 'held_back_cents', label: 'Held back', num: true, render: (r) => $(r.held_back_cents) }, { key: 'held_back_until', label: 'Until', render: (r) => d(r.held_back_until) },
        { key: 'release_due_on', label: 'Release due', render: (r) => d(r.release_due_on) }, { key: 'released_cents', label: 'Released', num: true, render: (r) => $(r.released_cents) }]} /></PhoneWork></>);
  }
  if (tab === 'disputes') {
    const { rows } = await list('disputes', { ...(await listOrder(sp.sort, 'disputes')), limit: 200 });
    const face = await faces(user.id, rows);
    return (<><PageHead title="Disputes" />
      <PhoneWork testId="disputes" empty={{ icon: 'check', title: 'No disputes' }} rows={disputeRows(rows, { face, href: (n) => `/admin/bookings/${encodeURIComponent(n)}`, act: (r) => (r.evidence_submitted_at ? null : <Act action="dispute_submitted" payload={{ id: r.id }} label="Mark evidence submitted" refresh={['/admin/money']} />) })}>
      <Table<R> list="disputes" testId="disputes" rows={rows} empty="No disputes. A chargeback the bank opens shows up here with its deadline." cols={[{ key: 'opened_at', label: 'Opened', render: (r) => t(r.opened_at) }, { key: 'booking_number', label: 'Booking', render: (r) => <BookingLink n={r.booking_number} /> }, { key: 'amount_cents', label: 'Amount', num: true, render: (r) => $(r.amount_cents) }, { key: 'reason', label: 'Reason' },
        { key: 'status', label: 'Status', render: (r) => <Badge s={String(r.status)} /> }, { key: 'evidence_due_at', label: 'Evidence due', render: (r) => t(r.evidence_due_at) }, { key: 'owner_revenue_withheld_cents', label: 'Owner Revenue withheld', num: true, render: (r) => $(r.owner_revenue_withheld_cents) },
        { key: 'act', label: '', render: (r) => r.evidence_submitted_at ? `submitted ${t(r.evidence_submitted_at)}` : <Act action="dispute_submitted" payload={{ id: r.id }} label="Mark evidence submitted" refresh={['/admin/money']} /> }]} /></PhoneWork></>);
  }
  const { rows, count } = await list('payments', { eq: { ...(sp.status ? { status: sp.status } : {}), ...(sp.purpose ? { purpose: sp.purpose } : {}) }, ...(await listOrder(sp.sort, 'payments')), limit: 200 });
  const face = await faces(user.id, rows);
  return (<><PageHead title="All payments" kicker={`${count} payments`} purpose="Every payment, newest first. By day has the totals by method and the cash drawer." />
    <ListFilters id="admin-money-status" base="/admin/money?tab=payments" sp={sp} chips={{ name: 'status', label: 'Status', value: sp.status ?? '', options: [['', 'All'], ['succeeded', 'Succeeded'], ['pending', 'Pending'], ['authorized', 'Authorized'], ['failed', 'Failed']] }} />
    <PhoneWork testId="payments" empty={{ icon: 'wallet', title: 'No payments' }} rows={paymentRows(rows, { face, href: (n) => `/admin/bookings/${encodeURIComponent(n)}` })}>
      <Table<R> list="payments" testId="payments" rows={rows} empty="No payments." cols={[{ key: 'created_at', label: 'Date', render: (r) => t(r.created_at) }, { key: 'who', label: 'Booking or owner', render: (r) => r.booking_number ? <BookingLink n={r.booking_number} /> : String(r.owner_name ?? '') },
      { key: 'purpose', label: 'For', render: (r) => friendly(PURPOSE_LABEL, r.purpose) }, { key: 'kind', label: 'Kind', render: (r) => friendly(KIND_LABEL, r.kind) }, { key: 'method', label: 'Method', render: (r) => friendly(METHOD_LABEL, r.method) },
      { key: 'amount_cents', label: 'Amount', num: true, render: (r) => $(r.amount_cents) }, { key: 'status', label: 'Status', render: (r) => <Badge s={String(r.status)} /> },
      { key: 'card_last4', label: 'Card', render: (r) => cardLabel(r.card_brand, r.card_last4) }, { key: 'decline_count', label: 'Declines', num: true }, { key: 'next_retry_at', label: 'Next retry', render: (r) => t(r.next_retry_at) }, { key: 'dispute_status', label: 'Dispute' }]} /></PhoneWork></>);
}
