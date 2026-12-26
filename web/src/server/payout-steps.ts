// REQ-793: the Airwallex payout steps, pure (unit tested in payout-steps.test.ts). The database decides whether a payout
// may go (public.server_payout_claim, under a row lock); these only shape what Airwallex is sent and read its answers.

export interface PayoutBank { account_table: string; id: string; account_holder: string; institution_no: string; transit_no: string; account_no: string; account_last4: string; beneficiary_id: string | null }
export interface PayoutPayee { name?: string; company?: boolean; first_name?: string; last_name?: string | null; email?: string | null; street?: string | null; city?: string | null; province?: string | null; postal_code?: string | null }
export interface PayoutClaim { ok: true; payout_id: string; request_id: string; recover: boolean; amount_cents: number; reason: string; reference: string; bank: PayoutBank; payee: PayoutPayee }
export type ClaimAnswer = PayoutClaim | { ok: false; reason: string };

const PROVINCES: Record<string, string> = { ontario: 'ON', quebec: 'QC', 'british columbia': 'BC', alberta: 'AB', manitoba: 'MB', saskatchewan: 'SK', 'nova scotia': 'NS',
  'new brunswick': 'NB', 'newfoundland and labrador': 'NL', 'prince edward island': 'PE', yukon: 'YT', 'northwest territories': 'NT', nunavut: 'NU' };
const province = (p: string | null | undefined): string | null => {
  const t = (p ?? '').trim();
  if (/^[A-Za-z]{2}$/.test(t)) return t.toUpperCase();
  return PROVINCES[t.toLowerCase()] ?? null;
};

/** REQ-1061 (Dec 21 live): Airwallex refused every owner beneficiary with "This field is required" on bank_details.bank_name
 *  (the Canada page does not list it, the account asks for it). The name comes from the institution number (Payments Canada);
 *  an institution not listed still sends a name, so no payout waits on this table. */
const CA_BANKS: Record<string, string> = {
  '001': 'Bank of Montreal', '002': 'Bank of Nova Scotia', '003': 'Royal Bank of Canada', '004': 'Toronto-Dominion Bank',
  '006': 'National Bank of Canada', '010': 'Canadian Imperial Bank of Commerce', '016': 'HSBC Bank Canada', '030': 'Canadian Western Bank',
  '039': 'Laurentian Bank of Canada', '219': 'ATB Financial', '260': 'Citibank Canada', '320': "President's Choice Financial",
  '540': 'Manulife Bank of Canada', '612': 'Home Trust Company', '614': 'Tangerine Bank', '618': 'B2B Bank', '623': 'Equitable Bank',
  '815': 'Desjardins', '828': 'Central 1 Credit Union', '837': 'Meridian Credit Union'
};
export const caBankName = (institution: string): string => CA_BANKS[(institution ?? '').trim()] ?? `Canadian financial institution ${(institution ?? '').trim()}`;

/** The beneficiary for one verified Canadian bank account (Local EFT). Airwallex refuses one without
 *  address.country_code (REQ-1272, Dec 23 live), so the country always goes, with the parts of the address on file. */
export function beneficiaryBody(c: PayoutClaim, accountNumber: string, oneRoutingNumber = false): Record<string, unknown> {
  const p = c.payee;
  const digits = accountNumber.replace(/\D/g, '');
  if (!/^\d{7,21}$/.test(digits)) throw new Error('The account number on file is not 7 to 21 digits');
  if (!/^\d{3}$/.test(c.bank.institution_no) || !/^\d{5}$/.test(c.bank.transit_no)) throw new Error('The institution or transit number on file is not complete');
  // one number: the electronic form of the same two, a leading zero, the institution (3 digits), the transit (5 digits)
  const routing = oneRoutingNumber ? { account_routing_type1: 'routing_number', account_routing_value1: `0${c.bank.institution_no}${c.bank.transit_no}` }
    : { account_routing_type1: 'institution_number', account_routing_value1: c.bank.institution_no, account_routing_type2: 'transit_number', account_routing_value2: c.bank.transit_no };
  const prov = province(p.province);
  const postcode = (p.postal_code ?? '').replace(/\s/g, '').toUpperCase();
  const address = { country_code: 'CA', ...(p.street?.trim() ? { street_address: p.street.trim() } : {}), ...(p.city?.trim() ? { city: p.city.trim() } : {}),
    ...(prov ? { state: prov } : {}), ...(postcode ? { postcode } : {}) };
  const names = p.company ? { company_name: (p.name ?? c.bank.account_holder).trim() }
    : { first_name: (p.first_name || c.bank.account_holder.split(' ')[0] || '').trim(), last_name: (p.last_name || c.bank.account_holder.split(' ').slice(1).join(' ') || p.first_name || '').trim() };
  return {
    beneficiary: {
      type: 'BANK_ACCOUNT',
      entity_type: p.company ? 'COMPANY' : 'PERSONAL',
      ...names,
      address,
      bank_details: {
        account_currency: 'CAD', account_name: c.bank.account_holder.trim(), account_number: digits, bank_country_code: 'CA', local_clearing_system: 'EFT',
        bank_name: caBankName(c.bank.institution_no),
        ...routing
      }
    },
    nickname: `${(p.name ?? c.bank.account_holder).trim()} ${c.bank.account_last4}`.slice(0, 100),
    transfer_methods: ['LOCAL']
  };
}

/** The transfer: CAD to CAD, local, in dollars; the request id is the payout's own (set once by the database). */
export function transferBody(c: PayoutClaim, beneficiaryId: string): Record<string, unknown> {
  if (!Number.isInteger(c.amount_cents) || c.amount_cents <= 0) throw new Error('No amount');
  return {
    request_id: c.request_id, beneficiary_id: beneficiaryId, transfer_amount: (c.amount_cents / 100).toFixed(2), transfer_currency: 'CAD',
    source_currency: 'CAD', transfer_method: 'LOCAL', reason: c.reason, reference: c.reference
  };
}

/** Whether Airwallex's refusal is final (the request itself is wrong: the payout fails and goes back to the next run), or
 *  worth another try on the next tick (a lost connection, Airwallex down, the key refused, too many calls). A duplicate
 *  request id is never final: the transfer exists and is looked up by its request id. */
export function refusalIsFinal(e: unknown): boolean {
  const status = Number((e as { status?: number })?.status ?? 0);
  const code = String((e as { code?: string })?.code ?? '');
  // REQ-1446: Payment Acceptance says duplicate_request for the same thing: what was asked first may exist
  if (code === 'request_id_duplicate' || code === 'duplicate_request') return false;
  return status >= 400 && status < 500 && ![401, 403, 404, 408, 409, 429].includes(status);
}

/** Airwallex refused the kind of routing number (Dec 23 live: "Should be one of the following: [routing_number, biller_id]
 *  (field: beneficiary.bank_details.account_routing_type1)"). No payee was made, so the other form can be tried. */
export const refusesRouting = (e: unknown): boolean => refusalIsFinal(e) && /routing_number/.test(errorText(e)) && /account_routing_type1/.test(errorText(e));

/** The payee at Airwallex: the bank's two numbers as documented; when Airwallex wants one routing number, the same two in that form. */
export async function createPayee(create: (body: Record<string, unknown>) => Promise<{ id: string }>, c: PayoutClaim, accountNumber: string): Promise<string> {
  const made = await create(beneficiaryBody(c, accountNumber)).catch((e) => {
    if (!refusesRouting(e)) throw e;
    return create(beneficiaryBody(c, accountNumber, true));
  });
  if (!made?.id) throw new Error('Airwallex made the payee but gave no id');
  return made.id;
}

/** The CAD cash balance: Airwallex lists one row per account type (cash, yield, credit), and a payout leaves from cash. */
export const cadWallet = <T extends { currency?: string; account_type?: string }>(rows: T[]): T | undefined =>
  rows.find((x) => String(x.currency).toUpperCase() === 'CAD' && (x.account_type ?? 'cash').toLowerCase() === 'cash');

export const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e)).slice(0, 300);
