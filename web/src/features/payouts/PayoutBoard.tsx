import Link from '@/components/Link';
import { ListFilters } from '@/features/list-filters/ListFilters';
import { Act } from '@/features/admin/Act';
import { $, Badge, Card, PageHead, Table, Tiles, t, d } from '@/features/admin/ui';

// REQ-793 (6060): every payout (owners, staff, referral partners, investors) on one board, built once for Admin > Owner
// money > Payouts and Finance's Owner money (read only). Approve works only during the Sunday Admin call; Airwallex then
// sends it to the payee's verified bank account and it shows paid by itself. Record sent is for a payout paid by hand
// (no bank account on file), never one Airwallex sends.
export interface PayoutRow {
  id: string; created_at: string; payee_type: string; payee: string; kind: string; kind_label: string; amount_cents: number; status: string;
  scheduled_for: string | null; owner_statement_id: string | null; bank_last4: string | null; approved_by: string | null; call_approved_at: string | null;
  call_approved_by: string | null; awx_status: string | null; awx_transfer_id: string | null; awx_error: string | null; awx_sending: boolean; awx_stuck: boolean; awx_request_id: string | null;
  reference: string | null; paid_at: string | null; failure_reason: string | null;
}
export interface PayoutBoardData { on: boolean; call_open: boolean; next_call: string | null; rows: PayoutRow[]; partner_banks: Array<{ id: string; partner: string; partner_id: string; holder: string; last4: string; created_at: string }> }

const PAYEE: Record<string, string> = { owner: 'Owner', field_staff: 'Staff', referral_partner: 'Partner', investor: 'Investor' };
const waiting = (r: PayoutRow) => ['draft', 'pending_approval'].includes(r.status) || (r.status === 'approved' && !r.call_approved_at);

export function PayoutBoard({ data, base, sp, admin }: { data: PayoutBoardData; base: string; sp: Record<string, string | undefined>; admin: boolean }) {
  const rows = data.rows;
  const R = [base.split('?')[0]!];
  const sum = (xs: PayoutRow[]) => $(xs.reduce((n, r) => n + Number(r.amount_cents ?? 0), 0));
  const w = rows.filter(waiting);
  const going = rows.filter((r) => r.status === 'sent' || (r.status === 'approved' && r.call_approved_at));
  return (<>
    <PageHead title="Payouts" purpose="Money going out to owners, staff and partners. Each payout is approved in the Sunday Admin call, then Airwallex sends it to the payee's verified bank account." />
    <p className="small" data-testid="payouts-state">
      {data.on ? 'Airwallex payouts are on.' : 'Airwallex payouts are off: approved payouts wait.'}{' '}
      {data.call_open ? 'The Admin call is on now: payouts can be approved.' : `Payouts are approved in the Admin call${data.next_call ? `, next ${t(data.next_call)}` : ''}.`}
    </p>
    <Tiles items={[{ k: 'Waiting for the call', v: String(w.length), sub: sum(w), href: `${base}&status=waiting`, warn: w.length > 0 },
      { k: 'Approved, Airwallex sending', v: String(going.length), sub: sum(going), href: `${base}&status=sent` },
      { k: 'Failed', v: String(rows.filter((r) => r.status === 'failed').length), href: `${base}&status=failed`, warn: rows.some((r) => r.status === 'failed') },
      { k: 'Paid', v: String(rows.filter((r) => r.status === 'paid').length), href: `${base}&status=paid` }]} />
    {admin && <div className="ad-actions">
      <Act action="payouts_build" label="Build the payout run now" refresh={R} done="Built." testId="payouts-build" />
      <Act action="payouts_switch" payload={{ on: !data.on }} label={data.on ? 'Turn Airwallex payouts off' : 'Turn Airwallex payouts on'} variant="quiet" refresh={R}
        confirm={data.on ? 'Approved payouts stop going out until you turn this on again.' : 'Approved payouts go out through Airwallex within 5 minutes.'} testId="payouts-switch" />
    </div>}
    <ListFilters id="payouts-status" base={base} sp={sp} chips={{ name: 'status', label: 'Status', value: sp.status ?? '', options: [['', 'All'], ['waiting', 'Waiting for the call'], ['approved', 'Approved'], ['sent', 'Sending'], ['paid', 'Paid'], ['failed', 'Failed'], ['cancelled', 'Cancelled']] }} />
    <Table<PayoutRow & Record<string, unknown>> testId="payouts" rows={rows as Array<PayoutRow & Record<string, unknown>>} empty="No payouts yet. The run is built before each Admin call from approved statements, pay runs and partner commissions."
      cols={[{ key: 'created_at', label: 'Created', render: (r) => t(r.created_at) },
        { key: 'payee', label: 'Payee', render: (r) => <>{r.payee} <span className="muted small">{PAYEE[r.payee_type] ?? r.payee_type}</span></> },
        { key: 'kind_label', label: 'For', render: (r) => r.owner_statement_id ? <Link prefetch={false} className="link" href={`/admin/statements/${r.owner_statement_id}`}>{r.kind_label}</Link> : r.kind_label },
        { key: 'amount_cents', label: 'Amount', num: true, render: (r) => $(r.amount_cents) },
        { key: 'bank_last4', label: 'Bank', render: (r) => r.bank_last4 ? `ending ${r.bank_last4}` : <span className="muted">none verified</span> },
        { key: 'scheduled_for', label: 'Due', render: (r) => d(r.scheduled_for) },
        { key: 'status', label: 'Status', render: (r) => <><Badge s={r.status} />{r.awx_status && r.status !== 'paid' ? <span className="small muted"> Airwallex: {r.awx_status.toLowerCase().replace(/_/g, ' ')}</span> : null}</> },
        { key: 'call_approved_at', label: 'Approved in the call', render: (r) => r.call_approved_at ? `${t(r.call_approved_at)}${r.call_approved_by ? `, ${r.call_approved_by}` : ''}` : '' },
        { key: 'reference', label: 'Reference', render: (r) => r.reference ?? r.awx_error ?? r.failure_reason ?? '' },
        { key: 'paid_at', label: 'Paid', render: (r) => t(r.paid_at) },
        ...(admin ? [{ key: 'act', label: 'Actions', render: (r: PayoutRow) => <span className="ad-actions">
          {waiting(r) && data.call_open && <Act action="payout_approve" payload={{ id: r.id }} label={r.approved_by && !r.call_approved_at && r.status === 'pending_approval' ? 'Second approval' : 'Approve'} variant="primary" refresh={R}
            confirm={r.bank_last4 ? `Airwallex sends ${$(r.amount_cents)} to the account ending ${r.bank_last4} within 5 minutes.` : 'No bank account is verified: the payee is asked for one, or pay it by hand and record it.'} />}
          {['approved', 'sent'].includes(r.status) && !r.awx_sending && !(data.on && r.bank_last4 && r.call_approved_at) && <Act action="payout_paid" payload={{ id: r.id }} label="Record paid by hand" refresh={R} fields={[{ name: 'reference', label: 'Transfer reference', required: true }, { name: 'paid_at', label: 'Sent', type: 'datetime', value: new Date().toISOString() }]} />}
          {admin && r.awx_stuck && <Act action="payout_awx_not_sent" payload={{ id: r.id }} label="Not sent at Airwallex" confirm={`Open the Airwallex dashboard, Transfers, and search the request id ${r.awx_request_id}. Press this only when no transfer exists. The payout is marked failed and goes into the next run for approval.`} refresh={R} />}
          {['draft', 'pending_approval', 'approved'].includes(r.status) && !r.awx_sending && <Act action="payout_cancel" payload={{ id: r.id }} label="Cancel" fields={[{ name: 'reason', label: 'Reason', required: true }]} refresh={R} />}</span> }] : [])]} />
    {admin && data.partner_banks.length > 0 && <Card title="Partner bank accounts to verify" testId="partner-banks">
      <p className="small">Call the partner on the number on file and confirm the account before you verify it. Only a verified account is paid.</p>
      <Table<Record<string, unknown>> rows={data.partner_banks as unknown as Array<Record<string, unknown>>} cols={[{ key: 'partner', label: 'Partner', render: (r) => <Link prefetch={false} className="link" href={`/admin/referral-partners/${String(r.partner_id)}`}>{String(r.partner)}</Link> },
        { key: 'holder', label: 'Name on the account' }, { key: 'last4', label: 'Account', render: (r) => `ending ${String(r.last4)}` }, { key: 'created_at', label: 'Given', render: (r) => t(r.created_at) },
        { key: 'act', label: '', render: (r) => <Act action="partner_bank_verify" payload={{ id: r.id }} label="Verify" refresh={R} fields={[{ name: 'method', label: 'How you confirmed it', required: true, placeholder: 'Called the partner on the number on file' }]} /> }]} />
    </Card>}
  </>);
}
