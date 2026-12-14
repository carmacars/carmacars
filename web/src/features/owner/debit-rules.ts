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

/** REQ-1152: a failed set-up (Banking > Set up pre-authorized debit). `log` is what goes to the site's errors (Airwallex's status,
 *  code and message, every run of 4+ digits masked so no bank number is ever kept); `owner` is what the owner reads. A refusal of
 *  the bank details shows Airwallex's reason; a problem of ours (key, permission, 5xx) never asks the owner to retype anything. */
export function debitSetupRefusal(e: unknown): { log: string; owner: string } {
  const mask = (s: string) => s.replace(/\d{4,}/g, '****').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (e instanceof AirwallexError) {
    const log = mask(`PAD set-up refused: Airwallex ${e.status} ${e.code ?? ''}: ${e.message}`);
    if ([400, 422].includes(e.status) && /bank|account|institution|transit|routing|owner_name|name/i.test(`${e.code ?? ''} ${e.message}`)) {
      return { log, owner: `Airwallex refused the bank details: ${mask(e.message)}. Check them and try again.` };
    }
    return { log, owner: 'Bank debit set-up is not available right now. Our team has been told and will email you once it works. Nothing was saved.' };
  }
  return { log: mask(`PAD set-up failed: ${String((e as Error)?.message ?? e)}`), owner: 'The bank account could not be sent to Airwallex. Try again in a moment, or call us.' };
}
