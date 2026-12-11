// REQ-793: the checks of a partner's bank account form (the database checks again). Pure, unit-tested.
export interface PartnerBankInput { holder: string; institution_no: string; transit_no: string; account_no: string }

export function checkPartnerBank(p: PartnerBankInput): Record<string, string> {
  const fe: Record<string, string> = {};
  if ((p.holder ?? '').trim().length < 2) fe.holder = 'Enter the name on the account.';
  if (!/^\d{3}$/.test((p.institution_no ?? '').trim())) fe.institution_no = 'The institution number is 3 digits.';
  if (!/^\d{5}$/.test((p.transit_no ?? '').trim())) fe.transit_no = 'The transit number is 5 digits.';
  if (!/^\d{7,21}$/.test((p.account_no ?? '').replace(/[\s-]/g, ''))) fe.account_no = 'The account number is 7 to 21 digits.';
  return fe;
}

/** The words of the form (web PartnerBank.tsx and the app's partner page). */
export const PARTNER_BANK_WORDS = {
  title: 'Where we pay you',
  current: (last4: string, holder: string) => `Bank account ending ${last4}, in the name of ${holder}. Your commissions are paid to it by bank transfer.`,
  pending: (last4: string) => `Bank account ending ${last4} received. We will call you to confirm it before the first payment.`,
  none: 'Add a Canadian bank account and your approved commissions are paid to it by bank transfer.',
  change: 'Change my bank account',
  label: { holder: 'Name on the account', institution_no: 'Institution number (3 digits)', transit_no: 'Transit number (5 digits)', account_no: 'Account number' } as Record<keyof PartnerBankInput, string>,
  save: 'Save my bank account',
  saving: 'Saving',
  note: 'Only the last 4 digits are shown again. We never ask for bank details by email or text.'
};
