import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { plainAddress, type Mime } from '@/features/turo/email';
import { emailNotice, isDeposited, parseEtransferNotice } from '@/features/money/etransfer-notice';
import { interacSigned } from '@/features/money/interac-dkim';

const SR = { role: 'service_role' as const };

/** 5350 (REQ-038): a bank's "NAME sent you $X" email to etransfer_receipts (app.etransfer_receive matches the booking and
 *  makes the Check e-Transfer for Finance). Only the parsed fields go to the database. null: not an e-Transfer received.
 *  REQ-1354: Interac's own signature is checked here, because the live path (Cloudflare) adds no Google header and anyone can
 *  write one; a deposited
 *  e-Transfer with a proven sender is recorded on its booking by the database, without a person.
 *  Used by /api/inbound/etransfer (the Apps Script) and /api/inbound/store (every email to the inboxes, REQ-999). */
export async function receiveEtransferEmail(raw: string, m: Mime): Promise<unknown | null> {
  const body = m.text || m.html.replace(/<br\s*\/?>|<\/p>|<\/div>|<\/tr>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
  if (!parseEtransferNotice(m.subject, body)) return null;
  const signed = await interacSigned(raw);
  // REQ-1509: a person writing about their own e-Transfer is a person's email, never a bank notice
  const n = emailNotice(plainAddress(m.from), signed.ok, m.subject, body);
  if (!n) return null;
  const ref = m.messageId || `${m.date?.toISOString() ?? ''}|${n.amount_cents}|${n.bank_reference ?? ''}|${n.sender_name ?? ''}`;
  return rpc('server_etransfer_receive', { p: { source: 'bank_email', ref: ref.slice(0, 200), ...n, sent_at: m.date?.toISOString() ?? null,
    verified: signed.ok, deposited: isDeposited(`${m.subject}\n${body}`), sender_check: signed.why } as unknown as Json }, SR);
}
