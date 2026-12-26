import Link from '@/components/Link';
import { Act } from '@/features/admin/Act';
import { $, Table, d } from '@/features/admin/ui';

// The expenses logged from receipts (5143), newest first, with their photos (opened through the staff or Admin file route).
// REQ-977 (the co-owner doc 2 edit 20): who spent, how it was paid, the reimbursement, the booking or claim, and Correct: the
// person who logged it, Finance or an Admin fix what the photo read gave (the photo and the first read are kept).
export type ExpenseEntry = { id: string; expense_on: string; vendor: string | null; category: string; category_label: string | null; description: string; amount_cents: number; hst_cents: number;
  payer: 'company' | 'owner'; vehicle_name: string | null; owner_status: string | null; voided: boolean | null; photos: string[]; by: string | null;
  spent_by?: string | null; spent_by_name?: string | null; paid_how?: string | null; reimbursement_status?: string | null; booking_number?: string | null; claim_number?: string | null; fixed_at?: string | null; may_fix?: boolean };
const HOW: Record<string, string> = { own: 'own money', company_card: 'company card', cash: 'cash' };
const BACK: Record<string, string> = { pending: 'to approve', owed: 'owed back', paid: 'paid back', declined: 'not paid back' };

export function ExpenseEntries({ rows, base, categories = [] }: { rows: ExpenseEntry[]; base: '/admin' | '/staff'; categories?: Array<{ code: string; label: string }> }) {
  const refresh = [`${base}/expenses`];
  return (
    <Table<ExpenseEntry & Record<string, unknown>> list="expense-entries" testId="expense-entries" rows={rows as Array<ExpenseEntry & Record<string, unknown>>} caption="Expenses logged from receipts"
      empty="No expense logged from a receipt yet."
      cols={[{ key: 'expense_on', label: 'Date', render: (r) => d(r.expense_on) }, { key: 'vendor', label: 'Shop', render: (r) => r.vendor ?? '' },
        { key: 'category_label', label: 'Category', className: 'wrap' }, { key: 'vehicle_name', label: 'Car', render: (r) => [r.vehicle_name ?? 'No car', r.booking_number, r.claim_number].filter(Boolean).join(' · ') },
        { key: 'payer', label: 'Paid by', render: (r) => (r.payer === 'owner' ? `Owner's statement${r.owner_status && r.owner_status !== 'open' ? ` (${r.owner_status})` : ''}` : r.voided ? 'CarmaCars (void)'
          : <>{base === '/admin' && r.spent_by && r.spent_by_name ? <Link prefetch={false} className="link" href={`/admin/staff/${r.spent_by}`}>{r.spent_by_name}</Link> : r.spent_by_name ?? 'CarmaCars'}{r.paid_how ? `, ${HOW[r.paid_how] ?? r.paid_how}` : ''}{r.reimbursement_status ? ` (${BACK[r.reimbursement_status] ?? r.reimbursement_status})` : ''}</>) },
        { key: 'amount_cents', label: 'Total', num: true, render: (r) => $(r.amount_cents + r.hst_cents) },
        { key: 'photos', label: 'Receipt', render: (r) => <span className="row">{r.photos.map((p, i) => <a key={p} className="link" href={`${base}/documents/${p}`} target="_blank" rel="noopener">Photo {i + 1}</a>)}</span> },
        { key: 'by', label: 'Logged by', render: (r) => `${r.by ?? ''}${r.fixed_at ? ' (corrected)' : ''}` },
        { key: 'fix', label: '', render: (r) => (r.may_fix && !r.voided ? <Act ops action="expense_fix" payload={{ id: r.id }} label="Correct" refresh={refresh} done="Corrected." testId={`expense-fix-${r.id}`} fields={[
          { name: 'vendor', label: 'Shop or vendor', value: r.vendor ?? '' }, { name: 'expense_on', label: 'Date on the receipt', type: 'date', value: r.expense_on },
          ...(categories.length ? [{ name: 'category', label: 'Category', type: 'select' as const, value: r.category, options: categories.map((c) => [c.code, c.label] as [string, string]) }] : []),
          { name: 'amount_cents', label: 'Amount before tax', type: 'money', value: r.amount_cents }, { name: 'hst_cents', label: 'HST', type: 'money', value: r.hst_cents },
          { name: 'description', label: 'Description', value: r.description }, { name: 'booking_number', label: 'Booking (empty: none)', value: r.booking_number ?? '' }]} /> : '') }]} />
  );
}
