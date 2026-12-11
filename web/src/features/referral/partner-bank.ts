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
