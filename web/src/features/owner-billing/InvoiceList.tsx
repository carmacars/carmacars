import { SortBar, SortedItems, CarBar, CarItems } from '@/components/portal-ui/SortedList';
import { newestFirst } from '@/lib/sort';
import Link from '@/components/Link';
import { money } from '@/lib/format';
import { Badge, d } from '@/features/admin/ui';
import { INVOICE_BADGE, KIND_LABEL, statusText } from './shared';
import { Act } from '@/features/admin/Act';

// Every owner invoice of an owner, an application or everyone (migration 0067): drafts, issued, partly paid, paid,
// void, each opening its own page.
export interface InvoiceRow { id: string; invoice_number: string; owner_id: string; owner_name: string; vehicle_id: string; vehicle_name: string; kind: string; kind_label: string; title: string | null;
  period_month: string | null; status: string; total_cents: number; balance_cents: number; paid_cents: number; billing_date: string; issued_at: string | null; due_on: string | null;
  created_at: string; void_reason: string | null; replaces: string | null; replaced_by: string | null; credit_for: string | null; partly_paid: boolean; application_number: string | null; from_statement?: boolean;
  /** REQ-1023 (6540): the combined invoice this invoice is a line of */ combined_into?: string | null }
/** REQ-1023 (6540): a combined invoice: one line per invoice of the owner; its money is read from those invoices. */
export interface MasterRow { id: string; invoice_number: string; owner_id: string; owner_name: string; title: string; status: string; total_cents: number; balance_cents: number;
  partly_paid: boolean; line_count: number; vehicle_name: string; created_at: string; issued_at: string | null; void_reason: string | null }
export interface InvoiceListData { rows: InvoiceRow[]; counts: { draft: number; open: number; paid: number; void: number }; cars: Array<{ id: string; name: string; owner_id: string }>;
  masters?: MasterRow[]; /** open invoices of the owner not on a combined invoice (owner lists only) */ combinable?: number | null;
  /** 6613: the owner's choice for open invoices against the payout (owner lists only) */
  payout_choice?: { choice: 'deduct' | 'pay_first'; chosen_by_owner: boolean; open_count: number; open_cents: number; waiting: Array<{ statement_number: string; payout_cents: number }> } | null }

const month = (iso: string | null) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-CA', { timeZone: 'UTC', month: 'long', year: 'numeric' }) : '');
export const invoiceWhat = (i: Pick<InvoiceRow, 'title' | 'kind' | 'period_month'>) => i.title ?? (i.kind === 'monthly' ? `Monthly fees, ${month(i.period_month)}` : KIND_LABEL[i.kind] ?? i.kind);

export function InvoiceList({ data, owner = true, newHref, testId = 'invoice-list', ownerId }: { data: InvoiceListData; owner?: boolean; newHref?: string; testId?: string;
  /** an owner's list: the "Combine into one invoice" button (REQ-1023) */ ownerId?: string }) {
  const masters = data.masters ?? [];
  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--s-2)' }}>
        {ownerId && data.payout_choice && data.payout_choice.open_count > 0 && <div className="small" data-testid="invoice-payout-choice">
          {data.payout_choice.choice === 'pay_first' ? 'Owner pays invoices first; the payout waits' : 'Open invoices come off the payout'}{data.payout_choice.chosen_by_owner ? ' (owner chose)' : ''}
          {data.payout_choice.waiting.length > 0 ? `. Waiting: ${data.payout_choice.waiting.map((w) => w.statement_number).join(', ')}` : ''}{' '}
          <Act action="owner_payout_choice" payload={{ owner_id: ownerId, choice: data.payout_choice.choice === 'pay_first' ? 'deduct' : 'pay_first' }} variant="ghost" testId="invoice-payout-choice-switch"
            label={data.payout_choice.choice === 'pay_first' ? 'Deduct from the payout instead' : 'Let the owner pay first'}
            confirm={data.payout_choice.choice === 'pay_first' ? 'Take the open invoices off the payout? Draft statements are rebuilt; a waiting payout can then be approved, with the invoices left for the next statement.' : 'Hold the payout until the owner pays the open invoices? Draft statements are rebuilt without them.'} /></div>}
        <p className="small muted">{data.counts.draft} draft · {data.counts.open} open · {data.counts.paid} paid · {data.counts.void} void</p>
        <span className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)' }}>
          {ownerId && (data.combinable ?? 0) >= 2 && <Act action="owner_invoice_combine" payload={{ owner_id: ownerId }} label="Combine open invoices into one" variant="ghost"
            testId="invoice-combine" go="/admin/invoices/{invoice_number}" done="Combined. Check it, then issue it."
            confirm={`Make one combined invoice with a line for each of the ${data.combinable} open and draft invoices? Each invoice stays as it is; nothing is sent to the owner.`} />}
          {newHref && <Link prefetch={false} className="btn btn--primary btn--sm" href={newHref} data-testid="invoice-new">New invoice</Link>}
        </span>
      </div>
      {masters.length > 0 && (
        <><CarBar rows={masters} /><ul className="ow-rows" data-testid={`${testId}-combined`} aria-label="Combined invoices">{<CarItems rows={newestFirst(masters, 'created_at')}>{(m) => (
          <li key={m.id} data-invoice={m.invoice_number} data-status={m.status}>
            <Link prefetch={false} className="ow-row-link" href={`/admin/invoices/${m.invoice_number}`}><b>{m.invoice_number}</b> · {m.title}</Link>
            <span className="ow-amount">{money(m.total_cents, { cents: true })}</span>
            <span className="ow-meta">
              <Badge s={m.partly_paid ? 'sent' : INVOICE_BADGE[m.status] ?? m.status}>{statusText(m.status, m.partly_paid)}</Badge>
              <span>{m.vehicle_name}</span>{owner && <span>{m.owner_name}</span>}
              <span>{m.status === 'draft' ? `Made ${d(m.created_at)}` : `Issued ${d(m.issued_at ?? m.created_at)}`}</span>
              {m.balance_cents > 0 && m.status !== 'void' && <span>{money(m.balance_cents, { cents: true })} owing</span>}
              {m.status === 'void' && m.void_reason && <span>Void: {m.void_reason}</span>}
            </span>
          </li>)}</CarItems>}
        </ul></>)}
      {data.rows.length ? (
        <><SortBar list="owner-invoice-list" rows={data.rows} /><ul className="ow-rows" data-testid={testId}><SortedItems list="owner-invoice-list" rows={data.rows}>{(i) => (
          <li key={i.id} data-invoice={i.invoice_number} data-status={i.status}>
            <Link prefetch={false} className="ow-row-link" href={`/admin/invoices/${i.invoice_number}`}><b>{i.invoice_number}</b> · {invoiceWhat(i)}</Link>
            <span className="ow-amount">{money(i.total_cents, { cents: true })}</span>
            <span className="ow-meta">
              <Badge s={i.partly_paid ? 'sent' : INVOICE_BADGE[i.status] ?? i.status}>{statusText(i.status, i.partly_paid, i.from_statement)}</Badge>
              <span>{i.vehicle_name}</span>{owner && <span>{i.owner_name}</span>}
              <span>{i.status === 'draft' ? `Made ${d(i.created_at)}` : `Issued ${d(i.issued_at ?? i.billing_date)}`}</span>
              {i.due_on && !['paid', 'void', 'draft'].includes(i.status) && <span>Due {d(i.due_on)}</span>}
              {i.balance_cents > 0 && !['paid', 'void', 'draft'].includes(i.status) && <span>{money(i.balance_cents, { cents: true })} owing</span>}
              {i.status === 'void' && i.void_reason && <span>Void: {i.void_reason}</span>}
              {i.replaced_by && <span>Replaced by {i.replaced_by}</span>}{i.replaces && <span>Replaces {i.replaces}</span>}{i.credit_for && <span>Credit for {i.credit_for}</span>}
              {i.combined_into && <span data-testid="invoice-combined-into">On {i.combined_into}</span>}
            </span>
          </li>)}</SortedItems>
        </ul></>) : <p className="pt-empty muted">No invoices yet.</p>}
    </div>
  );
}
