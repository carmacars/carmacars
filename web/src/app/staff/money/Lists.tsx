import { listOrder } from '@/server/list-sorts';
import Link from '@/components/Link';
import { ListFilters } from '@/features/list-filters/ListFilters';
import type { vaPage } from '@/server/va';
import { Act } from '@/features/admin/Act';
import { $, Badge, PageHead, Table, d, t } from '@/features/admin/ui';
import { KIND_LABEL, METHOD_LABEL, PURPOSE_LABEL, cardLabel, friendly } from '@/features/money/ledger';
import { depositRows, faces, paymentRows, refundRows } from '@/features/money/phone-money';
import { PhoneTop, PhoneWork } from '@/features/phone/Work';
import { money } from '@/lib/format';

type Ctx = Awaited<ReturnType<typeof vaPage>>;
type R = Record<string, unknown>;
const bk = (n: unknown) => (n ? <Link prefetch={false} className="link" href={`/staff/bookings/${encodeURIComponent(String(n))}?tab=money`}>{String(n)}</Link> : null);
const REFUND_REASON: Record<string, string> = { cancellation: 'Cancelled by the renter', carmacars_cancelled: 'Cancelled by CarmaCars', driver_not_verifiable: 'Driver could not be verified',
  pricing_error: 'Pricing error', breakdown_unused_days: 'Breakdown: days not used', goodwill: 'Goodwill', duplicate: 'Charged twice', other: 'Other' };

// Finance > Money's lists (r27 consolidation: Admin's All payments, Refunds and Deposits tabs for the finance role). The
// rows come through va_list, which lets finance list these tables (migration 0031); deciding a refund stays on By day,
// within the finance member's limit, as before.

export async function Payments({ ctx, status, sort }: { ctx: Ctx; sort?: string; status?: string }) {
  const { rows, count } = await ctx.list<R>('payments', { eq: status ? { status } : {}, ...(await listOrder(sort, 'payments')), limit: 200 });
  const face = await faces(ctx.user.id, rows, { va: ctx.fn, aal: ctx.aal });
  return (<>
    <PageHead title="All payments" kicker={`${count} payments`} purpose="Every payment, newest first. By day has the totals by method and the cash drawer." />
    <ListFilters id="staff-money-lists-status" base="/staff/money?tab=payments" sp={{ tab: 'payments', ...(status ? { status } : {}) }} chips={{ name: 'status', label: 'Status', value: status ?? '', options: [['', 'All'], ['succeeded', 'Succeeded'], ['pending', 'Pending'], ['authorized', 'Authorized'], ['failed', 'Failed']] }} />
    <PhoneWork testId="payments" empty={{ icon: 'wallet', title: 'No payments' }} rows={paymentRows(rows, { face, href: (n) => `/staff/bookings/${encodeURIComponent(n)}?tab=money` })}>
      <Table<R> list="payments" testId="payments" rows={rows} empty="No payments." cols={[{ key: 'created_at', label: 'Date', render: (r) => t(r.created_at) }, { key: 'booking_number', label: 'Booking', render: (r) => bk(r.booking_number) },
      { key: 'purpose', label: 'For', render: (r) => friendly(PURPOSE_LABEL, r.purpose) }, { key: 'kind', label: 'Kind', render: (r) => friendly(KIND_LABEL, r.kind) }, { key: 'method', label: 'Method', render: (r) => friendly(METHOD_LABEL, r.method) },
      { key: 'amount_cents', label: 'Amount', num: true, render: (r) => $(r.amount_cents) }, { key: 'status', label: 'Status', render: (r) => <Badge s={String(r.status)} /> },
      { key: 'card_last4', label: 'Card', render: (r) => cardLabel(r.card_brand, r.card_last4) }, { key: 'next_retry_at', label: 'Next retry', render: (r) => t(r.next_retry_at) }]} /></PhoneWork>
  </>);
}

export async function Refunds({ ctx, status, sort }: { ctx: Ctx; sort?: string; status?: string }) {
  const { rows } = await ctx.list<R>('refunds', { eq: status ? { status } : {}, ...(await listOrder(sort, 'refunds')), limit: 200 });
    const face = await faces(ctx.user.id, rows, { va: ctx.fn, aal: ctx.aal });
    const act = (r: R) => ['approved', 'processing', 'failed'].includes(String(r.status)) ? <Act ops action="refund_issue" payload={{ id: r.id }} label={r.status === 'failed' ? 'Issue again' : 'Issue the refund'} variant="primary"
          confirm={`Send ${$(r.amount_cents)} back to the card it was paid with. It is sent once, even if you press twice.`} refresh={['/staff/money']} done="Refund sent." /> : null;
  return (<>
    <PageHead title="Refunds" purpose="Every refund and where it is." />
    <ListFilters id="staff-money-lists-status" base="/staff/money?tab=refunds" sp={{ tab: 'refunds', ...(status ? { status } : {}) }} chips={{ name: 'status', label: 'Status', value: status ?? '', options: [['', 'All'], ['pending_approval', 'Waiting for approval'], ['approved', 'Approved'], ['paid', 'Paid'], ['failed', 'Failed']] }} />
    <PhoneWork testId="refunds" empty={{ icon: 'swap', title: 'No refunds' }} rows={refundRows(rows, { face, why: REFUND_REASON, act, href: (n) => `/staff/bookings/${encodeURIComponent(n)}?tab=money` })}>
      <Table<R> list="refunds" testId="refunds" rows={rows} empty="No refunds." cols={[{ key: 'created_at', label: 'Requested', render: (r) => t(r.created_at) }, { key: 'booking_number', label: 'Booking', render: (r) => bk(r.booking_number) },
      { key: 'reason', label: 'Reason', render: (r) => friendly(REFUND_REASON, r.reason) }, { key: 'amount_cents', label: 'Amount', num: true, render: (r) => $(r.amount_cents) },
      { key: 'status', label: 'Status', render: (r) => r.status === 'pending_approval' ? <Link prefetch={false} className="link" href="/staff/money?tab=day">Waiting: decide it on By day</Link> : <Badge s={String(r.status)} /> },
      { key: 'due_by', label: 'Due by', render: (r) => d(r.due_by) }, { key: 'paid_at', label: 'Paid', render: (r) => t(r.paid_at) },
      { key: 'act', label: '', render: (r) => act(r) }]} /></PhoneWork>
  </>);
}

export async function Deposits({ ctx, sort }: { ctx: Ctx; sort?: string }) {
  const { rows } = await ctx.list<R>('deposits', { ...(await listOrder(sort, 'deposits')), limit: 200 });
    const face = await faces(ctx.user.id, rows, { va: ctx.fn, aal: ctx.aal }), held = rows.filter((r) => r.status === 'held').reduce((n, r) => n + Number(r.amount_cents ?? 0), 0);
  return (<>
    <PageHead title="Deposits" purpose="Every deposit held or due, what was applied and when it is due back." />
    <PhoneTop lead={held ? `${money(held)} held` : 'No deposit is held'} day={`${rows.filter((r) => r.status === 'held').length} of ${rows.length} deposits`}>{null}</PhoneTop><PhoneWork testId="deposits" empty={{ icon: 'shield', title: 'No deposits held or due' }} rows={depositRows(rows, { face, href: (n) => `/staff/bookings/${encodeURIComponent(n)}?tab=money` })}>
      <Table<R> list="deposits" testId="deposits" rows={rows} empty="No deposits held or due." cols={[{ key: 'booking_number', label: 'Booking', render: (r) => bk(r.booking_number) }, { key: 'amount_cents', label: 'Amount', num: true, render: (r) => $(r.amount_cents) },
      { key: 'method', label: 'Method', render: (r) => friendly(METHOD_LABEL, r.paid_method ?? r.method) }, { key: 'status', label: 'Status', render: (r) => <Badge s={String(r.status)} /> },
      { key: 'applied_cents', label: 'Applied', num: true, render: (r) => $(r.applied_cents) }, { key: 'held_back_cents', label: 'Held back', num: true, render: (r) => $(r.held_back_cents) },
      { key: 'release_due_on', label: 'Release due', render: (r) => d(r.release_due_on) }, { key: 'released_cents', label: 'Released', num: true, render: (r) => $(r.released_cents) }]} /></PhoneWork>
  </>);
}
