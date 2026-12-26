import { More } from '@/features/portal/Chrome';
import Link from '@/components/Link';
import { QuickRange } from '@/components/QuickRange';
import { torontoToday } from '@/lib/nav/range';
import { GetForm } from '@/components/GetForm';
import { Act } from '@/features/admin/Act';
import { $, Badge, Card, PageHead, Table, Tiles, d, t } from '@/features/admin/ui';
import { CHANNELS, CHANNEL_LABEL, refundMaths, type Channel, type Ledger, type LedgerDay, type LedgerRow, type RefundItem } from './ledger';
import { DateRangePicker } from '@/components/DateRangePicker';
import { bookingPics } from '@/server/car-pics';
import { PhoneFold } from '@/features/phone/Phone';
import { PhoneFolds, PhoneOnly } from '@/features/phone/Only';
import { PhoneOrder, PhoneSlot, PhoneTop, PhoneWork } from '@/features/phone/Work';
import { statePill } from './phone-money';

// Payments (0151), for an Admin and for Finance: a date range and the methods, the totals of each day by method, the cash
// drawer expected against the count, every payment with friendly labels, and every refund requested anywhere with the
// policy maths, approved or declined in the same row. One screen in both portals; the database decides who may do what.
type R = Record<string, unknown>;

export async function PaymentsView({ l, base, bookingBase }: { l: Ledger; base: string; bookingBase: string }) {
  const q = new URLSearchParams({ from: l.from, to: l.to, ...(l.methods.length ? { method: l.methods.join(',') } : {}) });
  const refresh = [base];
  const used = CHANNELS.filter((c) => l.totals[c] && (l.totals[c]!.in || l.totals[c]!.out || l.totals[c]!.count));
  const bk = (n: unknown) => (n ? <Link prefetch={false} className="link" href={`${bookingBase}/${encodeURIComponent(String(n))}`}>{String(n)}</Link> : null);
  const sum = (k: 'in' | 'out') => used.reduce((a, c) => a + (l.totals[c]?.[k] ?? 0), 0);
  const pics = await bookingPics([...l.rows, ...l.refunds].map((r) => r.booking_number)); // the app's rows (REQ-1323)
  const range = l.from === l.to ? d(l.from) : `${d(l.from)} to ${d(l.to)}`;
  const asked = l.refunds.filter((r) => r.status === 'pending_approval').length, off = l.days.some((x) => x.cash_difference_cents);
  const save = <a className="btn btn--ghost btn--sm" href={`/api/payments/export?${q.toString()}`} data-testid="payments-export" data-guide="payments-export" download>Export CSV</a>;
  const decide = (r: RefundItem) => (r.status === 'pending_approval' ? (
    <span className="adm-actions">
      {r.can_approve ? <Act ops action="refund_decide" payload={{ id: r.id, approve: true }} label="Approve" variant="primary" refresh={refresh} testId={`refund-approve-${r.booking_number}`} done="Approved." />
        : <span className="small muted">Above your limit: an Admin approves</span>}
      {r.can_decline && <Act ops action="refund_decide" payload={{ id: r.id, approve: false }} label="Decline" refresh={refresh} testId={`refund-decline-${r.booking_number}`}
        fields={[{ name: 'reason', label: 'Reason', required: true }]} done="Declined." />}
    </span>)
    : r.can_issue ? <Act ops action="refund_issue" payload={{ id: r.id }} label={r.status === 'failed' ? 'Issue again' : 'Issue the refund'} variant="primary" testId={`refund-issue-${r.booking_number}`}
        confirm={`Send ${$(r.amount_cents)} back the way it was paid. It is sent once, even if you press twice.`} refresh={refresh} done="Refund sent." /> : null);
  const plain = (x: string | null) => (x ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const iconOf = (c: string) => (/cash/.test(c) ? 'money' : /transfer|debit|payout/.test(c) ? 'swap' : /insurer/.test(c) ? 'shield' : 'wallet');
  return (
    <PhoneOrder>
      <PhoneSlot at={1}>
      <PhoneTop lead={`${$(sum('in'))} received`} day={range} figures={[{ key: 'net', icon: 'wallet', value: $(sum('in') - sum('out')), label: 'Net' }, { key: 'ref', icon: 'swap', value: $(sum('out')), label: 'Refunded' },
        { key: 'ask', icon: 'alert', value: asked, label: 'Refunds waiting', urgent: asked > 0 }, { key: 'cash', icon: 'money', value: off ? 'Off' : 'Balanced', label: 'Cash drawer', urgent: off }]}>
      <PageHead title="Payments" kicker={l.from === l.to ? d(l.from) : `${d(l.from)} to ${d(l.to)}`}
        purpose="Payments and refunds by day and method, and the cash drawer.">
        {save}
      </PageHead>
      {/* r27: the range's money first, as the Now view's dark band (admin and Finance alike) */}
      <Tiles items={[
        { k: 'Received', v: $(sum('in')), sub: `${used.reduce((a, c) => a + (l.totals[c]?.count ?? 0), 0)} payments` },
        { k: 'Net', v: $(sum('in') - sum('out')), sub: l.from === l.to ? 'this day' : 'these days' },
        { k: 'Refunds waiting', v: String(l.refunds.filter((r) => r.status === 'pending_approval').length), sub: 'to approve or decline', href: '#c-refunds-waiting', warn: l.refunds.some((r) => r.status === 'pending_approval') },
        { k: 'Cash drawer', v: (() => { const off = l.days.filter((x) => x.cash_difference_cents); return off.length ? 'Off' : 'Balanced'; })(), sub: l.days.some((x) => x.cash_difference_cents) ? 'a count does not match' : 'every count matches', warn: l.days.some((x) => x.cash_difference_cents) }
      ]} />
      <More summary="More figures" testId="payments-more-figures"><Tiles items={[
        { k: 'Refunded', v: $(sum('out')) }
      ]} /></More></PhoneTop>
      </PhoneSlot>
      <PhoneSlot at={2}>
      <PhoneFold title={range} hint={l.methods.length ? l.methods.map((c) => CHANNEL_LABEL[c]).join(', ') : 'Every method'} icon="calendar">
      {/* a base with its own query (Admin: /admin/money?tab=day) keeps it: a GET form drops the action's query */}
      <GetForm className="adm-filters pay-filters" action={base.split('?')[0]!} data-testid="payments-filters" data-guide="payments-filters">
        {[...new URLSearchParams(base.split('?')[1] ?? '')].map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <QuickRange base={base.split('?')[0]!} keep={{ ...Object.fromEntries(new URLSearchParams(base.split('?')[1] ?? '')), ...Object.fromEntries(new URLSearchParams(q.toString())) }} from={l.from} to={l.to} today={torontoToday()} customId="pay-from-input" />
        <DateRangePicker id="pay-from-input" label="Dates" from={l.from} to={l.to} quick={false} />
        <fieldset className="pay-methods"><legend className="label">Methods (none ticked: all)</legend>
          {CHANNELS.map((c) => <label key={c} className="check"><input type="checkbox" name="method" value={c} defaultChecked={l.methods.includes(c)} data-testid={`pay-m-${c}`} /> <span>{CHANNEL_LABEL[c]}</span></label>)}
        </fieldset>
        <div className="row"><button className="btn btn--primary btn--sm" type="submit" data-testid="pay-apply">Show</button>
          <Link prefetch={false} className="btn btn--quiet btn--sm" href={base}>Today</Link></div>
      </GetForm></PhoneFold>
      </PhoneSlot>
      <PhoneSlot at={3}>

      <PhoneWork title="Refunds waiting" count={asked} testId="refund-queue" rows={l.refunds.map((r) => ({ id: r.id, href: `${bookingBase}/${encodeURIComponent(r.booking_number)}`, title: r.who ?? r.booking_number, sub: `${r.booking_number} \u00b7 ${r.reason_label}`, note: refundMaths(r), pic: pics[r.booking_number] ?? null, right: $(r.amount_cents), urgent: r.status === 'pending_approval',
        pills: [statePill(r.status, r.status === 'pending_approval' ? 'Waiting' : undefined), { label: `Asked ${t(r.created_at)}${r.requested_by ? ` by ${r.requested_by}` : ''}` }], act: decide(r) ?? undefined }))}>
      <Card title="Refunds waiting" testId="refund-queue" tone={l.refunds.some((r) => r.status === 'pending_approval') ? 'next' : undefined}>
        <Table<RefundItem & R> list="money-refunds" rows={l.refunds as Array<RefundItem & R>} empty="No refund waiting." cols={[
          { key: 'created_at', label: 'Asked', render: (r) => <>{t(r.created_at)}{r.requested_by ? <span className="small muted"> by {r.requested_by}</span> : null}</> },
          { key: 'booking_number', label: 'Booking', render: (r) => <>{bk(r.booking_number)}{r.who ? <span className="small muted"> {r.who}</span> : null}</> },
          { key: 'reason_label', label: 'Why' },
          { key: 'maths', label: 'Policy', className: 'wrap', render: (r) => <span className="small" data-testid={`refund-maths-${r.booking_number}`}>{refundMaths(r)}</span> },
          { key: 'amount_cents', label: 'Refund', num: true, render: (r) => <b>{$(r.amount_cents)}</b> },
          { key: 'status', label: 'Status', render: (r) => <Badge s={r.status}>{r.status === 'pending_approval' ? 'Waiting' : undefined}</Badge> },
          { key: 'act', label: 'Decide', render: (r) => decide(r) }]} />
      </Card></PhoneWork>
      </PhoneSlot>
      <PhoneSlot at={5}><PhoneFolds>

      <Card title="Totals by method" testId="payments-totals">
        <Table<R> order="totals by way of paying" rows={used.map((c) => ({ c, ...l.totals[c] }))} rowKey={(r) => String(r.c)} empty="No payments in these days." cols={[
          { key: 'c', label: 'Method', render: (r) => CHANNEL_LABEL[r.c as Channel] },
          { key: 'count', label: 'Payments', num: true },
          { key: 'in', label: 'Received', num: true, render: (r) => $(r.in) },
          { key: 'out', label: 'Refunded', num: true, render: (r) => $(r.out) },
          { key: 'net', label: 'Net', num: true, render: (r) => <b>{$(Number(r.in) - Number(r.out))}</b> }]} />
        {used.length > 1 && <p className="small" data-testid="payments-grand">All methods: received {$(sum('in'))}, refunded {$(sum('out'))}, net <b>{$(sum('in') - sum('out'))}</b>.</p>}
      </Card>

      <Card title="Each day" testId="payments-days">
        <Table<LedgerDay & R> list="money-days" rows={l.days as Array<LedgerDay & R>} rowKey={(r) => r.day} empty="No days." cols={[
          { key: 'day', label: 'Day', render: (r) => d(r.day) },
          { key: 'by_method', label: 'By method', className: 'wrap', render: (r) => <span className="small">{CHANNELS.filter((c) => r.by_method[c]).map((c) => `${CHANNEL_LABEL[c]} ${$(r.by_method[c]!.in - r.by_method[c]!.out)}`).join(' · ') || 'nothing'}</span> },
          { key: 'in_cents', label: 'Received', num: true, render: (r) => $(r.in_cents) },
          { key: 'out_cents', label: 'Refunded', num: true, render: (r) => $(r.out_cents) },
          { key: 'cash_expected_cents', label: 'Cash expected', num: true, render: (r) => $(r.cash_expected_cents) },
          { key: 'cash_counted_cents', label: 'Cash counted', num: true, render: (r) => r.cash_counted_cents === null ? <span className="muted small">not counted</span>
              : <span data-testid={`cash-counted-${r.day}`}>{$(r.cash_counted_cents)}{r.cash_counted_by ? <span className="small muted"> {r.cash_counted_by}</span> : null}</span> },
          { key: 'cash_difference_cents', label: 'Difference', num: true, render: (r) => r.cash_difference_cents === null ? '' : r.cash_difference_cents === 0
              ? <span className="small" data-testid={`cash-diff-${r.day}`}>balanced</span>
              : <span className="adm-flag adm-flag--red" data-testid={`cash-diff-${r.day}`}>{r.cash_difference_cents > 0 ? 'over ' : 'short '}{$(Math.abs(r.cash_difference_cents))}</span> },
          { key: 'act', label: '', render: (r) => <Act ops action="cash_drawer_count" payload={{ day: r.day }} label={r.cash_counted_cents === null ? 'Record the count' : 'Count again'} testId={`cash-count-${r.day}`}
              fields={[{ name: 'counted_cents', label: 'Cash counted in the drawer', type: 'money', required: true, value: r.cash_counted_cents ?? r.cash_expected_cents }, { name: 'note', label: 'Note' }]} refresh={refresh} done="Count recorded." /> }]} />
      </Card>

      </PhoneFolds></PhoneSlot>
      <PhoneSlot at={4}>
      <PhoneWork title="Payments" count={l.rows.length} testId="payments-rows" empty={{ icon: 'wallet', title: 'No payments in these days' }} rows={l.rows.map((r) => ({ id: r.id, href: r.booking_number ? `${bookingBase}/${encodeURIComponent(r.booking_number)}` : null, title: r.who ?? r.what, sub: [r.booking_number, r.who ? r.what : null].filter(Boolean).join(' \u00b7 ') || null,
        ...(r.booking_number && pics[r.booking_number] ? { pic: pics[r.booking_number] } : { icon: iconOf(r.channel) }), note: [t(r.at), r.reference ? `ref ${r.reference}` : null, r.recorded_by ? `recorded by ${r.recorded_by}` : 'online'].filter(Boolean).join(', '),
        right: `${r.direction === 'out' ? '-' : ''}${$(r.amount_cents)}`, pills: [statePill(r.status), { label: r.channel_label }, ...(plain(r.how) && plain(r.how) !== plain(r.channel_label) ? [{ label: r.how }] : [])] }))}>
      <Card title={`Payments (${l.rows.length})`} testId="payments-rows">
        <Table<LedgerRow & R> list="money-in" rows={l.rows as Array<LedgerRow & R>} empty="No payments in these days for these methods." cols={[
          { key: 'at', label: 'When', render: (r) => t(r.at) },
          { key: 'channel_label', label: 'Method' },
          { key: 'what', label: 'What', className: 'wrap' },
          { key: 'how', label: 'How', className: 'wrap', render: (r) => <>{r.how}{r.reference ? <span className="small muted"> ref {r.reference}</span> : null}</> },
          { key: 'booking_number', label: 'Booking', render: (r) => <>{bk(r.booking_number)}{r.who ? <span className="small muted"> {r.who}</span> : null}</> },
          { key: 'amount_cents', label: 'Amount', num: true, render: (r) => <span className={r.direction === 'out' ? 'pay-out' : r.direction === 'held' ? 'muted' : undefined}>{r.direction === 'out' ? '-' : ''}{$(r.amount_cents)}</span> },
          { key: 'status', label: 'Status', render: (r) => r.status },
          { key: 'recorded_by', label: 'Recorded by', render: (r) => r.recorded_by ?? <span className="small muted">online</span> }]} />
      </Card></PhoneWork>
      </PhoneSlot>
      <PhoneSlot at={6}><PhoneOnly>{save}</PhoneOnly></PhoneSlot>
    </PhoneOrder>
  );
}
