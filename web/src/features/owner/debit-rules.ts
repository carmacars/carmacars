import { AirwallexError } from '../../integrations/payments/airwallex-api.ts';

// REQ-792: the pure rules of the owner's pre-authorized debit (the server files use them; unit tested in airwallex.test.ts).

export interface DebitBank { holder: string; institution: string; transit: string; account: string }

/** The account numbers as Canadian banks print them: checked before anything is sent (3, 5 and 7 to 12 digits). */
export function bankProblem(b: DebitBank): string | null {
  if (!b.holder.trim()) return 'Enter the name on the bank account.';
  if (!/^\d{3}$/.test(b.institution)) return 'The institution number is 3 digits.';
  if (!/^\d{5}$/.test(b.transit)) return 'The transit number is 5 digits.';
  if (!/^\d{7,12}$/.test(b.account)) return 'The account number is 7 to 12 digits.';
  return null;
}

/** Airwallex's failure code in the words the database keys on: only insufficient funds adds a Late Fee (app.owner_debit_is_nsf). */
export function debitErrorCode(code: string | null | undefined, message: string | null | undefined): string | null {
  if (/insufficient[ _]funds|non-sufficient funds|not sufficient funds|\bnsf\b/i.test(`${code ?? ''} ${message ?? ''}`)) return 'insufficient_funds';
  return code ?? null;
}

/** A refusal that is the owner's: the consent or the bank account is refused. Any other refusal (key, request, unknown customer, 5xx)
 *  is ours: the same request id is sent again, and an attempt still unsent a day later goes to the payout (app.owner_debit_fallback);
 *  the owner never gets a failed debit, a Late Fee or arrears for our problem. */
export const permanentRefusal = (e: unknown): boolean =>
  e instanceof AirwallexError && [400, 402, 422].includes(e.status) && /consent|mandate|bank account|account (is )?(closed|not)|declin|reject/i.test(`${e.code ?? ''} ${e.message}`);
