// REQ-1552: what a cheque for a city ticket says, and what PostGrid's answers mean. No network here (payout-steps.test.ts).
import type { PostGridBank, PostGridCheque } from '../integrations/payments/postgrid.ts';

export interface CityClaim { ok: true; send_id: string; amount_cents: number; bank_id: string; notice: string; to: { name: string; line1: string; line2: string | null; city: string; postal: string } }
export interface Sender { name: string | null; address: string | null }

/** Our name and address on the cheque, from Program settings: "street, unit, city, ON A1A 1A1". Null when it is not complete. */
export function chequeFrom(s: Sender): Record<string, string> | null {
  const parts = (s.address ?? '').split(/,|\n/).map((x) => x.trim()).filter((x) => x && !/^canada$/i.test(x));
  const m = /^(?:ON|Ontario)\s+([A-Z]\d[A-Z])\s*(\d[A-Z]\d)$/i.exec(parts.at(-1) ?? '');
  if (!s.name?.trim() || !m || parts.length < 3) return null;
  const [line1, ...rest] = parts.slice(0, -2);
  return { companyName: s.name.trim(), addressLine1: line1!, ...(rest.length ? { addressLine2: rest.join(', ') } : {}), city: parts.at(-2)!, provinceOrState: 'ON', postalOrZip: `${m[1]} ${m[2]}`.toUpperCase(), countryCode: 'CA' };
}

export function chequeBody(c: CityClaim, from: Record<string, string>): Record<string, unknown> {
  if (!Number.isInteger(c.amount_cents) || c.amount_cents <= 0 || c.amount_cents > 50_000) throw new Error('No amount');
  if (!/^[A-Z0-9]{5,20}$/.test(c.notice)) throw new Error('No violation number');
  return {
    to: { companyName: c.to.name, addressLine1: c.to.line1, ...(c.to.line2 ? { addressLine2: c.to.line2 } : {}), city: c.to.city, provinceOrState: 'ON', postalOrZip: c.to.postal, countryCode: 'CA' },
    // the memo is printed on the front of the cheque, where each city asks for the number
    from, bankAccount: c.bank_id, amount: c.amount_cents, currencyCode: 'CAD', memo: `Violation ${c.notice}`, message: `Payment in full of violation number ${c.notice}.`,
    mailingClass: 'ca_post_lettermail', description: `Ticket ${c.notice}`, metadata: { send: c.send_id }
  };
}

/** mailed once it is handed to Canada Post; a cheque made with a test key is never mailed. */
export function outcomeOfCheque(c: Pick<PostGridCheque, 'live' | 'status'>): { status: 'sent' | 'mailed' | 'failed'; error?: string } {
  if (c.live !== true) return { status: 'failed', error: 'PostGrid is in test mode, so nothing was mailed' };
  if (c.status === 'processed_for_delivery' || c.status === 'completed') return { status: 'mailed' };
  if (c.status === 'cancelled') return { status: 'failed', error: 'it was cancelled in PostGrid' };
  return { status: 'sent' };
}

/** The one live Canadian account, or why there is none: with two, a person leaves only the one to pay from. */
export function chequeBank(banks: PostGridBank[]): PostGridBank | string {
  const ours = banks.filter((b) => b.bankCountryCode === 'CA' && b.live === true);
  if (ours.length === 1) return ours[0]!;
  if (ours.length > 1) return 'PostGrid has more than one Canadian bank account: keep only the one to pay tickets from';
  return banks.length ? 'PostGrid has no live Canadian bank account: check that the live key is used, not the test key' : 'Add our bank account in PostGrid first';
}
