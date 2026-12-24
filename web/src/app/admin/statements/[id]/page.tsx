import Link from '@/components/Link';
import { partialMonthNotice, periodOf } from '@/features/owner/period';
import { notFound } from 'next/navigation';
import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { door } from '@/server/door';
import { Act } from '@/features/admin/Act';
import { $, Badge, BookingLink, Card, Kv, PageHead, Table, bookingHref, d, label } from '@/features/admin/ui';
import type { NotCollected } from '@/features/owner/types';
import { FeeBreakdown } from '@/features/owner-fees/FeeBreakdown';
import type { FeeBreakdown as FeeData } from '@/features/owner-fees/model';
import { CarBar, CarItems } from '@/components/portal-ui/SortedList';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Owner statement', path: '/admin/statements', noindex: true, description: 'One owner statement, per vehicle.' });
type R = Record<string, unknown>;
type Veh = R & { vehicle: string; plate: string | null; lines: R[] };

export default async function Statement({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { read, user } = await page(`/admin/statements/${id}`);
  const s = await read<(R & { vehicles: Veh[]; owner_lines: R[]; row: R; not_collected?: NotCollected }) | null>('owner_statement', { id });
  if (!s?.row) notFound();
  // REQ-033 (5615): every rental on the statement against the terms stored for the car
  // REQ-973 (6570): every fee, booking by booking, as the shareholder sees it (any owner, for Admin and Finance)
  const [fees, audit] = await Promise.all([door<FeeData>(user.id, 'ops_read', 'fee_breakdown', { statement: id }).catch(() => null),
    door<{ checked: number; overridden: number; mismatches: Array<{ booking_number: string; problem: string }> } | null>(user.id, 'ops_read', 'statement_terms_audit', { statement: id }).catch(() => null)]);
  const r = s.row; const status = String(r.status);
  const fw = (s as { fee_waived?: { note: string } | null }).fee_waived ?? null;
  const R = [`/admin/statements/${id}`, '/admin/owner-money'];
  // r44 (2783): a statement shorter than a full period says so
  const partial = partialMonthNotice({ ...(r as { statement_month: string; period_starts_on?: string | null; period_ends_on?: string | null }), partial_month: (s as { partial_month?: boolean }).partial_month });
  return (<>
    <PageHead kicker={<><Link prefetch={false} className="link" href="/admin/owner-money?tab=statements">Owner statements</Link> · {String(r.owner_name)}</>} title={<>{periodOf(r as { statement_month: string })} statement, v{String(r.version)} <Badge s={status} /></>}>
      <a className="btn btn--ghost btn--sm" href={`/files/owner_statement/${id}`} data-testid="statement-pdf">{status === 'draft' ? 'Preview PDF' : 'PDF'}</a>
      <a className="btn btn--ghost btn--sm" href={`/admin/reports/export?kind=owner_statement&id=${id}`}>CSV</a>
      {status === 'draft' && <Act action="statement_build" payload={{ owner: r.owner_id, month: r.statement_month }} label="Rebuild" refresh={R} />}
      {status === 'draft' && <Act action="statement_approve" payload={{ id }} label="Approve" variant="primary" testId="statement-approve" confirm="Approve the statement: the payout is prepared for approval and the Owner can see it." refresh={R} />}
      {['approved', 'paid'].includes(status) && !r.sent_at && <Act action="statement_issue" payload={{ id }} label="Issue to the owner" refresh={R} />}
      {status === 'approved' && <Act action="statement_reissue" payload={{ id }} label="Reissue" variant="danger" fields={[{ name: 'reason', label: 'Reason', required: true }]} go="/admin/statements/{id}" />}
      {/* REQ-649 (5612): waive the management fee on this one statement, with a note; the next statement takes it again */}
      {['draft', 'approved'].includes(status) && !fw && <Act ops action="statement_waive_fee" payload={{ id }} label="Waive management fee" title="Waive the management fee on this statement" testId="statement-waive-fee"
        submitLabel="Waive the fee" done="Fee waived." refresh={R} go="/admin/statements/{id}" fields={[{ name: 'note', label: 'Note: why the fee is waived', required: true }]} />}
      {['draft', 'approved'].includes(status) && fw && <Act ops action="statement_waive_fee" payload={{ id, undo: true }} label="Take the fee again" variant="danger" testId="statement-unwaive-fee" confirm="Take the management fee on this statement again?" refresh={R} go="/admin/statements/{id}" />}
    </PageHead>
    {fw && <p className="alert" role="note" data-testid="statement-fee-waived"><span>Management fee waived on this statement: {fw.note}. The next statement takes the fee again.</span></p>}
    {audit && audit.mismatches.length > 0 && <p className="alert alert--warn" role="alert" data-testid="statement-terms-mismatch"><span>This statement does not match the stored terms: {audit.mismatches.map((m) => `${m.booking_number}: ${m.problem}`).join('; ')}.</span></p>}
    {audit && audit.mismatches.length === 0 && audit.checked > 0 && <p className="small" data-testid="statement-terms-ok">Checked against the stored terms: {audit.checked} rental{audit.checked === 1 ? '' : 's'}, all match{audit.overridden ? `, ${audit.overridden} set by an Admin for the booking` : ''}.</p>}
    {partial && <p className="alert" role="note" data-testid="statement-partial"><span>{partial}</span></p>}
    {/* r48 O (3081): the owner's forecast line, as on the owner's statement and the PDF */}
    {(s as { forecast?: { text?: string } | null }).forecast?.text && <p className="small" data-testid="statement-forecast">{(s as { forecast?: { text?: string } | null }).forecast!.text}</p>}
    <Kv rows={[['Owner Revenue', $(r.owner_revenue_cents)], ['Management fee (Revenue Share)', $(r.revenue_share_cents)], ['Deductions', $(r.deductions_cents)], ['Credits', $(r.credits_cents)], ['Balance brought forward', $(r.balance_brought_forward_cents)], ...(Number(r.invoices_owing_cents ?? 0) > 0 ? [['Still owed on invoices', $(-Number(r.invoices_owing_cents))] as [string, string]] : []), ['Payout', <b key="p" data-testid="statement-payout">{$(r.payout_cents)}</b>], ['Payout date', d(r.payout_date)], ['Approved', r.approved_at ? `${d(r.approved_at)}` : ''], ['Issued', d(r.sent_at)]]} />
    {/* 1702: revenue counts when earned; the part not paid yet, with the bookings behind it */}
    {s.not_collected?.line && <Card title={s.not_collected.line} testId="statement-not-collected">
      <Table order="lines of a statement" rows={s.not_collected.bookings as unknown as R[]} rowKey={(_, i) => String(i)} cols={[{ key: 'booking_number', label: 'Booking', render: (x) => <BookingLink n={String(x.booking_number)} /> }, { key: 'reason_label', label: 'Why' }, { key: 'cents', label: 'Not yet collected', num: true, render: (x) => $(x.cents) }]} />
    </Card>}
    <CarBar rows={s.vehicles} />
      {<CarItems rows={s.vehicles}>{(v) => (
      <Card key={String(v.vehicle_id)} title={`${v.vehicle} ${v.plate ?? ''}`} aside={<span className="small">{label(v.management_mode)} · payable {$(v.payable_cents)}</span>}>
        <Kv rows={[['Owner Revenue', $(v.owner_revenue_cents)], ['Management fee (Revenue Share)', $(v.revenue_share_cents)], ['Fees deducted', $(v.fees_deducted_cents)], ['Owner costs', $(v.owner_costs_deducted_cents)], ['Credits', $(v.credits_cents)], ...(v.flat_payment_cents ? [['Of which flat monthly payment', $(v.flat_payment_cents)] as [string, ReturnType<typeof $>]] : [])]} />
        <Table order="lines of a statement" rows={v.lines} rowKey={(_, i) => String(i)} empty="No activity in this period." cols={[{ key: 'line_type', label: 'Line' }, { key: 'description', label: 'Description', className: 'wrap' }, { key: 'booking_number', label: 'Booking', render: (x) => x.booking_number ? <BookingLink n={x.booking_number} /> : null }, { key: 'amount_cents', label: 'Amount', num: true, render: (x) => $(x.line_type === 'invoice_owing' ? -Number(x.fee_cents ?? 0) : x.amount_cents) }]} />
      </Card>)}</CarItems>}
    {fees && <FeeBreakdown data={fees} csvHref={`/files/owner_fee_breakdown/${id}?format=csv`} pdfHref={`/files/owner_fee_breakdown/${id}`} bookingHref={bookingHref} />}
    {s.owner_lines?.length > 0 && <Card title="Owner lines"><Table order="lines of a statement" rows={s.owner_lines} rowKey={(_, i) => String(i)} cols={[{ key: 'line_type', label: 'Line' }, { key: 'description', label: 'Description', className: 'wrap' }, { key: 'amount_cents', label: 'Amount', num: true, render: (x) => $(x.amount_cents) }]} /></Card>}
  </>);
}
