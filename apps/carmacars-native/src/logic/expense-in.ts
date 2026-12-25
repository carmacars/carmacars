// How an expense was paid and what it is for (REQ-977): the fields of web/src/features/expenses/ExpenseCapture.tsx, sent to the same action.
export type PaidHow = 'company_card' | 'own' | 'cash';
export interface ExpenseHow { payer: 'owner' | 'company'; paid: PaidHow; reimburse: string; spent_by: string; booking: string; claim: string }

export const expenseHow = (f: ExpenseHow) => ({ paid_how: f.payer === 'owner' ? 'company_card' : f.paid, reimburse: f.paid === 'own' && f.reimburse === 'yes',
  spent_by: f.spent_by || null, booking_number: f.booking.trim() || null, company_claim_id: f.claim || null });
