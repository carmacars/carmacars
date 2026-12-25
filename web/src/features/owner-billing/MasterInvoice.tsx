import { newestFirst } from '@/lib/sort';
import Link from '@/components/Link';
import { money } from '@/lib/format';
import { Act } from '@/features/admin/Act';
import { Badge, Card, Kv, PageHead, Table, d, t } from '@/features/admin/ui';
import { INVOICE_BADGE, statusText } from './shared';
import type { MasterRow } from './InvoiceList';

// REQ-1023 (6540): one combined invoice for the Admin. Each line is one of the owner's invoices, which keeps its own
// money; a payment recorded here is spread over them, oldest first. Nothing here emails the owner.
export type MasterLine = { id: string; invoice_number: string; what: string; vehicle_name: string | null; status: string; total_cents: number; paid_cents: number; deducted_cents: number; balance_cents: number; [k: string]: unknown };
export interface MasterDetail extends MasterRow {
  notes: string | null; due_on: string | null; voided_at: string | null; voided_by: string | null; paid_cents: number; deducted_cents: number; addable: number; lines: MasterLine[];
  can: { issue: boolean; void: boolean; remove: boolean; add: boolean; record_payment: boolean };
  history: Array<{ action: string; at: string; by: string | null }>;
}
const ACTION: Record<string, string> = { owner_invoice_master_combine: 'Combined', owner_invoice_master_add: 'Invoices added', owner_invoice_master_remove: 'Invoice removed',
  owner_invoice_master_issue: 'Issued (no email)', owner_invoice_master_pay: 'Payment recorded and spread', owner_invoice_master_void: 'Voided' };
const METHODS: Array<[string, string]> = [['e_transfer', 'e-Transfer'], ['cheque', 'Cheque'], ['cash', 'Cash'], ['bank_transfer', 'Bank transfer'], ['other', 'Another way']];

export function MasterInvoice({ m, today }: { m: MasterDetail; today: string }) {
  const here = `/admin/invoices/${m.invoice_number}`;
  const paths = [here, `/admin/owners/${m.owner_id}`, '/admin/owner-money'];
  const p = { id: m.id };
  return (
    <>
      <PageHead kicker={<><Link prefetch={false} className="link" href="/admin/owner-money?tab=invoices">Owner invoices</Link> · <Link prefetch={false} className="link" href={`/admin/owners/${m.owner_id}?tab=invoices`}>{m.owner_name}</Link></>}
        title={`${m.invoice_number}: ${m.title}`}>
        <Badge s={m.partly_paid ? 'sent' : INVOICE_BADGE[m.status] ?? m.status}>{statusText(m.status, m.partly_paid)}</Badge>
      </PageHead>
      {m.status === 'draft' && <p className="alert alert--info" role="status" data-testid="master-draft-note"><span>A draft: the owner sees nothing until you issue it. Issuing sends no email.</span></p>}
      {m.status === 'void' && <p className="alert alert--warn" role="status" data-testid="master-void-note"><span>Void{m.voided_at ? ` since ${t(m.voided_at)}` : ''}{m.voided_by ? ` (${m.voided_by})` : ''}: {m.void_reason}. Each invoice stands alone again.</span></p>}
      <div className="adm-cols adm-cols--main">
        <div className="stack">
          <Card title="Invoices on it" testId="master-lines">
            <p className="small muted">Each line is its own invoice. Its money stays on it: paid, deducted from a payout or voided there, the line follows.</p>
            <Table<MasterLine> order="line items of an invoice" rows={m.lines} caption="Invoices on this combined invoice" empty="No invoices on it." cols={[
              { key: 'invoice_number', label: 'Invoice', render: (l) => <Link prefetch={false} className="link" href={`/admin/invoices/${l.invoice_number}`}>{l.invoice_number}</Link> },
              { key: 'what', label: 'For', className: 'wrap', render: (l) => <>{l.what}{l.vehicle_name ? <><br /><span className="small muted">{l.vehicle_name}</span></> : null}</> },
              { key: 'status', label: 'Status', render: (l) => <Badge s={INVOICE_BADGE[l.status] ?? l.status}>{statusText(l.status)}</Badge> },
              { key: 'total_cents', label: 'Total', num: true, render: (l) => money(l.total_cents, { cents: true }) },
              { key: 'balance_cents', label: 'Owing', num: true, render: (l) => money(l.balance_cents, { cents: true }) },
              ...(m.can.remove ? [{ key: 'id', label: '', render: (l: MasterLine) => <Act action="owner_invoice_master_remove" payload={{ ...p, invoice: l.id }} label="Remove" variant="quiet" refresh={paths}
                testId={`master-remove-${l.invoice_number}`} confirm={`Take ${l.invoice_number} off this combined invoice? It stays as it is, on its own.`} done="Removed." /> }] : [])]} />
            <Kv rows={[['Total', <b key="t" data-testid="master-total">{money(m.total_cents, { cents: true })}</b>], ['Paid', money(m.paid_cents, { cents: true })],
              ...(m.deducted_cents ? [['Deducted from payouts', money(m.deducted_cents, { cents: true })] as [string, string]] : []),
              ['Owing', <b key="o" data-testid="master-owing">{money(m.balance_cents, { cents: true })}</b>]]} />
            {m.notes && <p className="small"><b>Notes:</b> {m.notes}</p>}
          </Card>
          {m.can.record_payment && (
            <Card title="Record a payment" testId="master-pay">
              <p className="small muted">One payment for the combined invoice. It pays the oldest invoice first, then the next. The owner gets no receipt email.</p>
              <Act action="owner_invoice_master_pay" payload={p} label="Record a payment" variant="primary" refresh={paths} testId="master-pay-open" done="Recorded on each invoice." submitLabel="Record"
                fields={[{ name: 'method', label: 'How it was paid', type: 'select', required: true, value: 'e_transfer', options: METHODS },
                  { name: 'reference', label: 'Reference (e-Transfer, cheque or transfer number)' },
                  { name: 'received_on', label: 'Received on', type: 'date', required: true, value: today },
                  { name: 'amount_cents', label: 'Amount', type: 'money', required: true, value: m.balance_cents },
                  { name: 'note', label: 'Note', type: 'textarea' }]} />
            </Card>)}
        </div>
        <div className="stack">
          <Card title="Combined invoice" testId="master-facts">
            <Kv rows={[['Owner', <Link key="o" prefetch={false} className="link" href={`/admin/owners/${m.owner_id}?tab=invoices`}>{m.owner_name}</Link>], ['Cars', m.vehicle_name],
              ['Invoices', String(m.line_count)], ['Made', t(m.created_at)], ['Issued', m.issued_at ? t(m.issued_at) : 'Not yet'], ['Due', m.due_on ? d(m.due_on) : '']]} />
            <p><a className="link small" href={`/files/owner_invoice/${m.id}`} target="_blank" rel="noreferrer" data-testid="master-pdf">PDF</a></p>
          </Card>
          <Card title="Actions" testId="master-actions">
            <div className="stack">
              {m.can.issue && <Act action="owner_invoice_master_issue" payload={p} label="Issue to the owner (no email)" variant="primary" refresh={paths} testId="master-issue" done="Issued. The owner sees it in their portal."
                confirm="Show this combined invoice in the owner's portal? Its draft invoices are issued with it. No email is sent." />}
              {m.can.add && m.addable > 0 && <Act action="owner_invoice_master_add" payload={p} label={`Add ${m.addable} more open ${m.addable === 1 ? 'invoice' : 'invoices'}`} refresh={paths} testId="master-add" done="Added." />}
              {m.can.void && <Act action="owner_invoice_master_void" payload={p} label="Void" variant="danger" refresh={paths} testId="master-void" done="Void. Each invoice stands alone again." submitLabel="Void"
                fields={[{ name: 'reason', label: 'Reason', required: true, type: 'textarea' }]} />}
            </div>
          </Card>
          <Card title="History">
            {m.history.length ? <ul className="adm-list">{newestFirst(m.history, 'at').map((h, k) => <li key={k}><span>{ACTION[h.action] ?? h.action.replace(/_/g, ' ')}</span><span className="small">{t(h.at)}{h.by ? ` · ${h.by}` : ''}</span></li>)}</ul> : <p className="small muted">Nothing yet.</p>}
          </Card>
        </div>
      </div>
    </>
  );
}
