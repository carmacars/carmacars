import Link from '@/components/Link';
import { Act } from '@/features/admin/Act';
import { More } from '@/features/portal/Chrome';
import { $, Badge, PageHead, Table, Tiles } from '@/features/admin/ui';

// REQ-1263 (7357): the payout run as the site holds it, built once for Admin > Owner money > This run and Finance's Owner
// money (read only). Every number is read from the statements, invoices and the pay run (app.payout_run_chart); nothing
// is typed. The total is the sum of the rows and is what the run sends once it is approved.
export interface RunInvoice { invoice_number: string; invoice_id: string; covers: string; taken_cents: number }
export interface RunCar { vehicle_id: string; name: string; onboarded_on: string | null; first_month_set: string | null; batch_month: string | null; shareholder: boolean; no_date: boolean;
  months: Array<{ month: string; invoice_number: string | null; status: string; insurance_cents: number }> }
export interface RunOwner {
  owner_id: string; name: string; shareholder: boolean; statement_id: string | null; statement_number: string | null; statement_status: string;
  earned_cents: number; brought_forward_cents: number; brought_forward_from: string | null; invoices: RunInvoice[]; invoices_cents: number;
  other_cents: number; carried_cents: number; carried: Array<{ invoice_number: string; owing_cents: number }>; to_pay_cents: number;
  payout_id: string | null; payout_status: string | null; payout_cents: number | null; waiting_on: string[]; cars?: RunCar[];
}
export interface ExpenseCheck { id: string; description: string; spent_on: string; amount_cents: number; hst_entered_cents: number; owed_now_cents: number; corrected_cents: number }
export interface RunStaff { name: string; expense_checks?: ExpenseCheck[]; period_start: string; period_end: string; pay_cents: number; deductions_cents: number; reimbursement_cents: number; net_cents: number; payout_status: string | null; held: boolean; waiting_on: string | null }
export interface LaterItem { kind: string; item: string; amount_cents: number; status: string; why: string | null; pay_on: string | null }
export interface StaffLater { name: string; total_cents: number; due_next_cents: number; next_pay_on: string | null; items: LaterItem[] }
export interface PayoutRunData { staff_later?: StaffLater[]; month: string | null; held: boolean; owners: RunOwner[]; staff: RunStaff[]; owners_cents: number; staff_cents: number; total_cents: number }

const WAIT: Record<string, string> = { bank: 'bank account', profile: 'profile', agreement: 'signatures', invoice_choice: 'invoice choice' };
const monthName = (m: string | null) => (m ? new Date(`${m}T12:00:00Z`).toLocaleDateString('en-CA', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : '');

export function PayoutRunChart({ data, admin, statementHref }: { data: PayoutRunData; admin: boolean; statementHref: (id: string) => string }) {
  const R = ['/admin/owner-money'];
  // an owner with nothing earned, taken off, carried or to pay is not in this run: folded under the table
  const idle = (o: RunOwner) => !o.to_pay_cents && !o.earned_cents && !o.brought_forward_cents && !o.invoices_cents && !o.other_cents && !o.carried_cents && !o.payout_id;
  const quiet = data.owners.filter(idle);
  return (<>
    <PageHead title="This run" purpose={data.month ? `${monthName(data.month)} statements and the pay run, as the site holds them.` : 'Statements and the pay run, as the site holds them.'} />
    <Tiles items={[{ k: 'Total to pay', v: $(data.total_cents) }, { k: 'Owners', v: $(data.owners_cents) }, { k: 'Staff', v: $(data.staff_cents) },
      { k: 'Status', v: data.held ? 'Held' : 'Approved', warn: data.held }]} />
    {admin && data.held && <div className="adm-actions">
      <Act action="payout_run_approve" label="Approve this run" variant="primary" refresh={R} testId="payout-run-approve"
        confirm={`Every held statement is approved and ${$(data.total_cents)} goes out to each payee once their bank account is on file.`} done="Approved." />
    </div>}
    <Table<RunOwner & Record<string, unknown>> order="one row an owner in the run" testId="payout-run-owners" rows={data.owners.filter((o) => !idle(o)) as Array<RunOwner & Record<string, unknown>>} empty="No owner is paid this month."
      cols={[{ key: 'name', label: 'Owner', render: (r) => <>{r.name}{r.shareholder ? <span className="muted small"> shareholder</span> : null}
          {(r.cars ?? []).length > 0 && <More summary="Cars and months">
            <ul className="small" data-testid="payout-run-cars">{/* order: the cars of one payout */ (r.cars ?? []).map((c) => <li key={c.vehicle_id}>{c.name}: {c.no_date ? <b>no onboarding date on file</b> : <>onboarded {c.onboarded_on ?? 'not set'}{c.first_month_set ? `, first month set to ${monthName(c.first_month_set)}` : ''}, first month {monthName(c.batch_month)}</>}
              {c.shareholder ? ', shareholder car ($0)' : c.months.length ? `; billed ${c.months.map((m) => `${monthName(m.month)} ${$(m.insurance_cents)}`).join(', ')}` : '; nothing billed'}</li>)}</ul></More>}</> },
        { key: 'statement_number', label: 'Statement', render: (r) => r.statement_id ? <Link prefetch={false} className="link" href={statementHref(r.statement_id)}>{r.statement_number}</Link> : <span className="muted">none</span> },
        { key: 'earned_cents', label: 'Earned', num: true, render: (r) => $(r.earned_cents) },
        { key: 'brought_forward_cents', label: 'Unpaid before', num: true, render: (r) => r.brought_forward_cents ? <span title={r.brought_forward_from ?? ''}>{$(r.brought_forward_cents)}</span> : '' },
        { key: 'invoices_cents', label: 'Invoices taken off', num: true, render: (r) => r.invoices.length ? <More summary={$(r.invoices_cents)}>
          <ul className="small">{r.invoices.map((i) => <li key={i.invoice_id}>{admin ? <Link prefetch={false} className="link" href={`/admin/invoices/${i.invoice_number}`}>{i.invoice_number}</Link> : <a className="link" href={`/files/owner_invoice/${i.invoice_id}`} target="_blank" rel="noopener">{i.invoice_number}</a>} {i.covers}: {$(i.taken_cents)}</li>)}</ul></More> : '' },
        { key: 'other_cents', label: 'Other costs', num: true, render: (r) => r.other_cents ? $(r.other_cents) : '' },
        { key: 'carried_cents', label: 'Carried to next', num: true, render: (r) => r.carried_cents ? <span title={r.carried.map((c) => `${c.invoice_number} ${$(c.owing_cents)}`).join(', ')}>{$(r.carried_cents)}</span> : '' },
        { key: 'to_pay_cents', label: 'To pay', num: true, render: (r) => <b>{$(r.to_pay_cents)}</b> },
        { key: 'statement_status', label: 'Status', render: (r) => <><Badge s={r.payout_status ?? r.statement_status} />{r.waiting_on.length ? <span className="small muted"> waits on {r.waiting_on.map((w) => WAIT[w] ?? w).join(', ')}</span> : null}</> }]} />
    {quiet.length > 0 && <More summary={`Nothing this month: ${quiet.length} ${quiet.length === 1 ? 'owner' : 'owners'}`} testId="payout-run-quiet">
      <Table<RunOwner & Record<string, unknown>> order="the owners with nothing in the run, by name" rows={quiet as Array<RunOwner & Record<string, unknown>>} cols={[{ key: 'name', label: 'Owner' },
        { key: 'statement_number', label: 'Statement', render: (r) => r.statement_id ? <Link prefetch={false} className="link" href={statementHref(r.statement_id)}>{r.statement_number}</Link> : <span className="muted">none</span> },
        { key: 'waiting_on', label: 'Missing for a payout', render: (r) => r.waiting_on.map((w) => WAIT[w] ?? w).join(', ') || 'nothing' }]} /></More>}
    {data.staff.length > 0 && <Table<RunStaff & Record<string, unknown>> order="one row a person in the run" testId="payout-run-staff" rows={data.staff as Array<RunStaff & Record<string, unknown>>}
      cols={[{ key: 'name', label: 'Staff' }, { key: 'pay_cents', label: 'Gross', num: true, render: (r) => $(r.pay_cents) },
        { key: 'deductions_cents', label: 'Deductions', num: true, render: (r) => $(r.deductions_cents) },
        { key: 'reimbursement_cents', label: 'Reimbursed', num: true, render: (r) => r.reimbursement_cents ? $(r.reimbursement_cents) : '' },
        { key: 'net_cents', label: 'Net', num: true, render: (r) => <b>{$(r.net_cents)}</b> },
        { key: 'payout_status', label: 'Status', className: 'wrap', render: (r) => <><Badge s={r.held ? 'held' : r.payout_status ?? 'waiting'} />{r.waiting_on ? <span className="small muted"> waits on {r.waiting_on.replace(/_/g, ' ')}</span> : null}
          {/* order: the lines to check of one payout */ (r.expense_checks ?? []).map((e) => <div key={e.id} className="small" data-testid="payout-run-expense-check">{e.description}, {e.spent_on}: HST typed {$(e.hst_entered_cents)} on {$(e.amount_cents)}
            {admin && <span className="adm-actions">
              <Act action="staff_expense_settle" payload={{ id: e.id, corrected: true }} label={`Pay ${$(e.corrected_cents)}`} refresh={R} done="Settled." />
              <Act action="staff_expense_settle" payload={{ id: e.id, corrected: false }} label={`Pay ${$(e.owed_now_cents)} as entered`} refresh={R} done="Settled." />
            </span>}</div>)}</> }]} />}
    {(data.staff_later ?? []).length > 0 && <More summary={`Paid later (before CPP, EI and tax): ${(data.staff_later ?? []).length} staff`} testId="payout-run-later">
      <Table<StaffLater & Record<string, unknown>> order="one row a person in the run" rows={(data.staff_later ?? []) as Array<StaffLater & Record<string, unknown>>}
        cols={[{ key: 'name', label: 'Staff' }, { key: 'due_next_cents', label: 'Next pay', num: true, render: (r) => $(r.due_next_cents) },
          { key: 'next_pay_on', label: 'On', render: (r) => r.next_pay_on ?? '' }, { key: 'total_cents', label: 'All owed', num: true, render: (r) => $(r.total_cents) },
          { key: 'items', label: 'What', render: (r) => <ul className="small">{/* order: the payments of one run by date */ r.items.map((i, n) => <li key={n}>{i.item}: {$(i.amount_cents)} {i.pay_on ? `paid ${i.pay_on}` : <span className="muted">not earned yet{i.why ? `: ${i.why}` : ''}</span>}</li>)}</ul> }]} />
    </More>}
  </>);
}
