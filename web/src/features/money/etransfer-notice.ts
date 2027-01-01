// 5350 (REQ-038, REQ-127): an e-Transfer the bank says arrived, read from its notice: the bank's or Interac's email (the
// mailbox posts it to /api/inbound/etransfer) or an Interac text to the Quo line (the Quo webhook). Only these fields go to
// the database (app.etransfer_receive), which finds the booking; the message itself is never stored. Pure, for the tests.

export interface EtransferNotice { amount_cents: number; sender_name: string | null; memo: string | null; bank_reference: string | null }

const clean = (s: string | undefined | null, max: number): string | null => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim().replace(/^["'“]+|["'”.]+$/g, '').trim();
  return t ? t.slice(0, max) : null;
};

// REQ-1412/Dec 30 2026: a renter's email demanding their deposit back ("Interac", "deposited") was read as the bank's
// notice, filed as automatic and seen by nobody. An email is a notice only from a bank or Interac (or signed by Interac).
const BANKS = /@([a-z0-9-]+\.)*(interac\.ca|rbc\.com|rbcroyalbank\.com|royalbank\.com|td\.com|cibc\.com|scotiabank\.com|bmo\.com|tangerine\.ca|simplii\.com|nbc\.ca|bnc\.ca|desjardins\.com|eqbank\.ca|atb\.com|meridiancu\.ca|vancity\.com|wealthsimple\.com|koho\.ca|neofinancial\.com)>?\s*$/i;
export const bankSender = (from: string): boolean => BANKS.test(from.trim());
/** The notice in an email, or null: only from a bank or Interac, or signed by Interac. */
export const emailNotice = (from: string, signed: boolean, subject: string, body: string): EtransferNotice | null =>
  (signed || bankSender(from) ? parseEtransferNotice(subject, body) : null);

/** A notice of money RECEIVED by Interac e-Transfer (not one we sent, not a request, not a reminder). */
export function isReceivedNotice(text: string): boolean {
  const t = text.replace(/\s+/g, ' ');
  if (!/e-?transfer/i.test(t) || !/interac/i.test(t)) return false;
  if (/\b(you sent|has been cancell?ed|was declined|reminder|request(ed)? money|money request|expired)\b/i.test(t)) return false;
  return /\b(sent you|has sent you|deposited|you'?ve received|you have received)\b/i.test(t);
}

/** REQ-1354: Interac says the money is in the account already (automatic deposit), so there is nothing left to accept. */
export function isDeposited(text: string): boolean {
  const t = text.replace(/\s+/g, ' ');
  return isReceivedNotice(t) && /\bautomatically deposited\b|\bfunds deposited\b/i.test(t) && !/\b(deposit your money|to deposit|accept (the|this|your))\b/i.test(t);
}

/** The amount, the sender, the message and the reference of a received e-Transfer notice, or null. */
export function parseEtransferNotice(subject: string, body: string): EtransferNotice | null {
  const all = `${subject}\n${body}`.replace(/\r/g, '');
  if (!isReceivedNotice(all)) return null;
  const flat = all.replace(/\s+/g, ' ');
  const amt = /\$\s?([0-9]{1,3}(?:,[0-9]{3})*|[0-9]+)(?:\.([0-9]{2}))?(?:\s?\(?CAD\)?)?/.exec(flat);
  if (!amt) return null;
  const amount_cents = Number(amt[1]!.replace(/,/g, '')) * 100 + Number(amt[2] ?? '0');
  if (!(amount_cents > 0) || amount_cents > 10_000_000) return null;
  // "Sent From: parth" and "received $X from parth and it has been": the name as the sender typed it, any case.
  const sender = /\bSent From:\s*(.{1,80}?)\s+(?:Amount|Message|Memo|Reference)\b/i.exec(flat)?.[1]
    ?? /received \$[0-9,.]+(?: \(?CAD\)?)? from (.{1,80}?) and it has been/i.exec(flat)?.[1]
    ?? /(?:^|[\s:,.])([A-Z][A-Za-z'.-]*(?:\s+[A-Z][A-Za-z'.-]*){0,4})\s+(?:has\s+)?sent\s+you/.exec(flat)?.[1]
    ?? /from\s+([A-Z][A-Za-z'.-]*(?:\s+[A-Z][A-Za-z'.-]*){0,4})(?=\s|[.,]|$)/.exec(flat)?.[1];
  const memo = /(?:^|\n)\s*(?:Message|Memo)\s*(?:from [^:\n]{1,60})?:\s*([^\n]{1,400})/i.exec(all)?.[1] ?? /\bMessage:\s*(.{1,200}?)(?:\s+(?:Reference|Ref)\b|$)/i.exec(flat)?.[1];
  const ref = /\b(?:Reference|Ref)(?:\s*(?:Number|No\.?|#))?\s*:?\s*([A-Z0-9]{6,40})\b/i.exec(flat)?.[1];
  return { amount_cents, sender_name: clean(sender, 120), memo: clean(memo, 400), bank_reference: clean(ref, 120) };
}
