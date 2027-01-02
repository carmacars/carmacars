// REQ-1552: what a cheque for a city ticket says, and what PostGrid's answers mean. No network here (payout-steps.test.ts).
import type { PostGridApi, PostGridBank, PostGridCheque } from '../integrations/payments/postgrid.ts';
import { errorText, refusalIsFinal } from './payout-steps.ts';

export interface CityClaim { ok: true; send_id: string; amount_cents: number; bank_id: string; notice: string; to: { name: string; line1: string; line2: string | null; city: string; postal: string } }
export type Call = (fn: string, args: Record<string, unknown>) => Promise<unknown>;
export interface ChequeRun { sent: number; held?: string; followed: number }
export type Due = { send: string | null; from: Sender; open: Array<{ send_id: string; cheque_id: string | null; stale: boolean }> };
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
    mailingClass: 'ca_post_lettermail', description: `Ticket ${c.notice} (${c.send_id})`, metadata: { send: c.send_id }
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

/** One run: every cheque on its way is looked up, then each ticket that passes is claimed in the database and only then asked of PostGrid. */
export async function runCheques(call: Call, mail: PostGridApi | null): Promise<ChequeRun> {
  const result = (send: string, p: Record<string, unknown>) => call('server_city_pay_result', { p_send: send, p });
  await call('server_city_pay_watch', {});
  const out: ChequeRun = { sent: 0, followed: 0 };
  let due = (await call('server_city_pay_due', {})) as Due;
  if (!mail) return { ...out, held: 'No PostGrid key' };
  for (const o of due.open) {
    try {
      const c = o.cheque_id ? await mail.cheque(o.cheque_id) : await mail.chequeBySend(o.send_id);
      // only a clear "no such cheque" a day later ends it: a person was told after 6 hours
      if (!c) { if (o.stale) await result(o.send_id, { status: 'failed', error: 'PostGrid has no cheque for it' }); continue; }
      await result(o.send_id, { ...outcomeOfCheque(c), cheque_id: c.id, cheque_number: c.number == null ? null : String(c.number) });
      out.followed += 1;
    } catch { /* asked again next run */ }
  }
  const from = chequeFrom(due.from);
  if (due.send && !from) return { ...out, held: 'Our mailing address in Program settings is not complete' };
  // at most ten a run: each claim is checked against the limits again
  for (let n = 0; n < 10 && due.send && from; n++) {
    const c = (await call('server_city_pay_claim', { p_ticket: due.send })) as CityClaim | { ok: false; reason: string };
    if (!c.ok) return { ...out, held: c.reason };
    try {
      const made = await mail.createCheque(chequeBody(c, from), c.send_id);
      await result(c.send_id, { ...outcomeOfCheque(made), cheque_id: made.id, cheque_number: made.number == null ? null : String(made.number) });
      out.sent += 1;
    } catch (e) {
      // asked and not answered: it may exist, so it stays claimed and is looked up by its own id next run
      if (refusalIsFinal(e)) await result(c.send_id, { status: 'failed', error: errorText(e) });
      return { ...out, held: errorText(e) };
    }
    due = (await call('server_city_pay_due', {})) as Due;
  }
  return out;
}
