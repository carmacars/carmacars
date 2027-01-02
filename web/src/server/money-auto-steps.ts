// REQ-1446: what Airwallex is sent for a checklist e-Transfer, and how its transfer statuses read. Pure (unit tested).

export interface AutoItem { kind: 'deposit' | 'refund' | 'payout'; id: string; rail: 'card_hold' | 'card_refund' | 'interac' | 'payout'; amount_cents: number; intent_id: string | null; refunded_cents?: number }
export interface AutoClaim {
  ok: true; send_id: string; kind: AutoItem['kind']; rail: AutoItem['rail']; booking_id: string; booking_number: string; amount_cents: number;
  request_id: string; destination: string; name: string; answer: string;
  address: { street?: string | null; city?: string | null; province?: string | null; postal_code?: string | null };
  server_actions: Array<{ action: string; payment_id: string }>;
}

/** Shown by the renter's bank when their email has no autodeposit; the answer is the booking number and the phone's end. */
export const SECURITY_QUESTION = 'CC number + last 4 of phone, no spaces';

export function interacBeneficiary(c: AutoClaim): Record<string, unknown> {
  const parts = c.name.trim().split(/\s+/);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.destination)) throw new Error('No email address to send the e-Transfer to');
  if (!/^[A-Za-z0-9]{3,25}$/.test(c.answer)) throw new Error('The security answer cannot be made from this booking');
  const postcode = (c.address.postal_code ?? '').replace(/\s/g, '').toUpperCase();
  return {
    beneficiary: {
      type: 'BANK_ACCOUNT', entity_type: 'PERSONAL', first_name: parts[0], last_name: parts.slice(1).join(' ') || parts[0],
      address: { country_code: 'CA', ...(c.address.street?.trim() ? { street_address: c.address.street.trim() } : {}), ...(c.address.city?.trim() ? { city: c.address.city.trim() } : {}),
        ...(postcode ? { postcode } : {}) },
      additional_info: { security_question: SECURITY_QUESTION, security_question_answer: c.answer },
      bank_details: { account_currency: 'CAD', account_name: c.name.trim(), bank_country_code: 'CA', local_clearing_system: 'INTERAC',
        account_routing_type1: 'email_address', account_routing_value1: c.destination }
    },
    nickname: `${c.name.trim()} ${c.booking_number}`.slice(0, 100),
    transfer_methods: ['LOCAL']
  };
}

export function interacTransfer(c: AutoClaim, beneficiaryId: string): Record<string, unknown> {
  if (!Number.isInteger(c.amount_cents) || c.amount_cents <= 0) throw new Error('No amount');
  return {
    request_id: c.request_id, beneficiary_id: beneficiaryId, transfer_amount: (c.amount_cents / 100).toFixed(2), transfer_currency: 'CAD',
    source_currency: 'CAD', transfer_method: 'LOCAL', reason: 'other_services', reference: `CarmaCars ${c.booking_number}`
  };
}

/** Airwallex's transfer status: still on its way, arrived, or stopped. */
export const outcomeOfTransfer = (status: string): 'sent' | 'done' | 'failed' =>
  status === 'PAID' ? 'done' : ['FAILED', 'CANCELLED', 'APPROVAL_REJECTED', 'APPROVAL_BLOCKED', 'APPROVAL_RECALLED'].includes(status) ? 'failed' : 'sent';

/** REQ-1554: 407 ETR on Airwallex's list of Canadian billers (read Jan 1 2027). The only biller this site pays. */
export const BILLER_407 = '990006';

/** 407 ETR as a payee, for our own account number with them. No money moves when it is made. */
export function billBeneficiary(accountNumber: string, bankName = false): Record<string, unknown> {
  if (!/^\d{6,50}$/.test(accountNumber)) throw new Error('The 407 account number on file is not complete');
  return {
    beneficiary: {
      type: 'BANK_ACCOUNT', entity_type: 'COMPANY', company_name: '407 ETR', address: { country_code: 'CA' },
      bank_details: { account_currency: 'CAD', account_name: '407 ETR', account_number: accountNumber, bank_country_code: 'CA', local_clearing_system: 'BILL_PAYMENT',
        account_routing_type1: 'biller_id', account_routing_value1: BILLER_407, ...(bankName ? { bank_name: '407 ETR' } : {}) }
    },
    nickname: `407 ETR ${accountNumber.slice(-4)}`,
    transfer_methods: ['LOCAL']
  };
}

export interface BillClaim { ok: true; send_id: string; request_id: string; amount_cents: number; beneficiary_id: string }
export function billTransfer(c: BillClaim): Record<string, unknown> {
  if (!Number.isInteger(c.amount_cents) || c.amount_cents <= 0) throw new Error('No amount');
  return {
    request_id: c.request_id, beneficiary_id: c.beneficiary_id, transfer_amount: (c.amount_cents / 100).toFixed(2), transfer_currency: 'CAD',
    source_currency: 'CAD', transfer_method: 'LOCAL', reason: 'other_services', reference: 'CarmaCars 407 ETR'
  };
}
