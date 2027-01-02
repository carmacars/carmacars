import { after } from 'next/server';
import type { Json } from '@/lib/db/types';
import { rpc } from '@/lib/db/repo';
import type { Mime } from '@/features/turo/email';
import { notACustomer, robotEmail, toInsuranceDesk } from '@/features/auto-reply/faq';
import { autoReply, inboundAck } from '@/server/auto-reply';
import { ownerEmailAnswer } from '@/server/owner-answer';

const SR = { role: 'service_role' as const };
/** "Sam Lee <sam@x.com>" gives "Sam Lee"; a bare address gives nothing. */
export const displayName = (from: string) => { const n = /^\s*"?([^"<@]+?)"?\s*</.exec(from)?.[1]?.trim(); return n && n.length > 1 ? n.slice(0, 120) : ''; };

/** A file came with the raw email. */
export const hasFiles = (raw: string) => /\b(?:file)?name\*?\s*=/i.test(raw);

/** What an email to one of our inboxes sets off: the lead (REQ-917), the instant "we got it" (REQ-1145) and the answer (REQ-732).
 *  answer false: the lead only (an older email a person may have answered already). owner: what ownerEmailAnswer already did with it (else it is asked here). null: not one of the inboxes with answers or leads. Used by /api/inbound/ask (the email forwarder) and /api/inbound/store (the
 *  rent@ mailbox script, whose emails never became leads: REQ-1380). A message seen before does nothing. */
export async function askInbound(m: Mime, to: string, from: string,
  { answer = true, files = false, owner: known, envelope = '' }: { answer?: boolean; files?: boolean; envelope?: string; owner?: Awaited<ReturnType<typeof ownerEmailAnswer>> } = {}): Promise<{ status?: string; skipped?: string } | null> {
  const local = to.split('@')[0] ?? '';
  const inboxes = ((await rpc('server_auto_reply_inboxes', {}, SR).catch(() => null)) as unknown as string[] | null) ?? [];
  // REQ-917 (6441): an inbox that is not answered by the model can still be a lead inbox (owners, contact, hello, rent, info, sales, help)
  const leadKind = to ? ((await rpc('server_email_lead_inbox', { p_inbox: local }, SR).catch(() => null)) as unknown as string | null) : null;
  const answered = inboxes.includes(local);
  if (!to || (!answered && !leadKind)) return null;
  if (!from || robotEmail(m.headers, `${m.from} ${from}`) || (envelope && robotEmail(m.headers, envelope))) return { skipped: 'automatic or our own' };
  if (notACustomer(from, m.subject, m.text.split(/\n(?:>|On .{0,120}wrote:|-- ?\n|_{5,})/)[0]!)) return { skipped: 'not a customer' };
  // REQ-917 (6441): every real email to a lead inbox is a lead, once (the message id), in Sales or the owner pipeline
  const ref = m.messageId || `${m.subject}|${m.text.slice(0, 200)}`;
  let duplicate = false, quiet = false;
  if (leadKind) {
    try {
      const l = (await rpc('server_email_lead', { p: { from, name: displayName(m.from), subject: m.subject, body: m.text.split(/\n(?:>|On .{0,120}wrote:|-- ?\n|_{5,})/)[0]!.slice(0, 3000), inbox: local, ref } as unknown as Json }, SR)) as unknown as { duplicate?: boolean; quiet?: boolean } | null;
      duplicate = !!l?.duplicate;
      quiet = !!l?.quiet;
    } catch (e) { console.error('inbound email lead', e instanceof Error ? e.message.slice(0, 200) : 'failed'); }
  }
  // REQ-1380, REQ-1509: an insurer, a supplier or mail a person has to sort gets no automatic email
  if (quiet) return { skipped: 'no automatic email' };
  // REQ-1145: every inbox that makes a lead is answered too (it was help@ only): 1. the instant "we got it" email (the REQ-1104
  // confirmation, once a day), 2. the answer below, 3. the lead above and the 6780 watch. A message seen before gets nothing.
  if (duplicate) return { status: 'duplicate' };
  if (!answer || toInsuranceDesk(m.headers)) return { status: 'lead' };
  // REQ-1374: an owner of ours gets the owner list's answer, or their own next step; never the renters' answer
  const owner = known ?? await ownerEmailAnswer(from, m.subject, m.text, ref, files);
  if (owner.answered) return { status: 'owner answered' };
  const ack = await inboundAck('email', from, displayName(m.from) || null, `${m.subject}\n${m.text.slice(0, 800)}`);
  const ownOnly = (!answered || (!!owner.owner && !!leadKind)) && !ack.answer;
  if (ownOnly && !ack.own) return { status: 'lead' };
  // the question: the subject and the new part of the message (quoted replies and signatures cut)
  const body = m.text.split(/\n(?:>|On .{0,120}wrote:|-- ?\n|_{5,})/)[0]!.slice(0, 1500);
  // REQ-732: the email is accepted at once. The answer goes out as a separate CarmaCars email (renter_auto_reply_email, 5587); a
  // question it cannot answer is a To do for staff (server_auto_reply_record), as before. Nothing waits inside the sender's mail session.
  const question = `${m.subject}\n${body}`.trim();
  const sender = from.toLowerCase();
  after(async () => {
    try {
      const o = await autoReply('email', sender, ownOnly ? body.trim() : question, { ownOnly });
      const text = o.status === 'sent' && o.answer ? o.answer : o.handoff_text ?? null;
      if (!text) return;
      await rpc('server_auto_reply_email_send', { p: { to: sender, subject: m.subject.replace(/^(re|fwd?):\s*/i, '').slice(0, 200), answer: text, ref } as unknown as Json }, SR);
    } catch (e) { console.error('inbound email auto-reply', e instanceof Error ? e.message.slice(0, 200) : 'failed'); }
  });
  return { status: 'accepted' };
}
