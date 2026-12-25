import { after, NextResponse } from 'next/server';
import type { Json } from '@/lib/db/types';
import { rpc } from '@/lib/db/repo';
import { jobAuthorized } from '@/server/job-auth';
import { parseMime, plainAddress } from '@/features/turo/email';
import { notACustomer, robotEmail } from '@/features/auto-reply/faq';
import { ownerReply } from '@/features/owner-help/help';
import { autoReply, inboundAck } from '@/server/auto-reply';

// AI auto-replies by email (release 36, migration 2110). The Worker's email handler (custom-worker.ts) posts each email sent
// to in.carmacars.ca that is not for trips@ here first, as raw MIME with the jobs' token. 404: not one of the inboxes of
// Program settings auto_reply_email_inboxes (the Worker then gives it to the Turo reader, as before). 200: handled, at once.
// REQ-732: the answer is not sent back inside the sender's mail session; it goes out later as its own email
// (renter_auto_reply_email). Robots, lists, bounces and our own addresses never get an answer. The message itself is never stored.
export const dynamic = 'force-dynamic';
/** "Sam Lee <sam@x.com>" gives "Sam Lee"; a bare address gives nothing. */
const displayName = (from: string) => { const n = /^\s*"?([^"<@]+?)"?\s*</.exec(from)?.[1]?.trim(); return n && n.length > 1 ? n.slice(0, 120) : ''; };
const SR = { role: 'service_role' as const };
const MAX = 1_000_000;

export async function POST(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  const to = plainAddress(req.headers.get('x-envelope-to') ?? '').toLowerCase();
  const inboxes = ((await rpc('server_auto_reply_inboxes', {}, SR).catch(() => null)) as unknown as string[] | null) ?? [];
  const local = to.split('@')[0] ?? '';
  // REQ-917 (6441): an inbox that is not answered by the model can still be a lead inbox (owners, contact, hello, rent, info, sales, help)
  const leadKind = to ? ((await rpc('server_email_lead_inbox', { p_inbox: local }, SR).catch(() => null)) as unknown as string | null) : null;
  const answered = inboxes.includes(local);
  if (!to || (!answered && !leadKind)) return NextResponse.json({ handled: false }, { status: 404 });
  const raw = await req.text();
  if (!raw || raw.length > MAX) return NextResponse.json({ handled: true, error: 'empty or too large' });
  const m = parseMime(raw);
  const from = plainAddress(req.headers.get('x-envelope-from') ?? '') || plainAddress(m.from);
  if (!from || robotEmail(m.headers, `${m.from} ${from}`)) return NextResponse.json({ handled: true, skipped: 'automatic or our own' });
  if (notACustomer(from, m.subject)) return NextResponse.json({ handled: true, skipped: 'not a customer' });
  // REQ-917 (6441): every real email to a lead inbox is a lead, once (the message id), in Sales or the owner pipeline
  const ref = m.messageId || `${m.subject}|${m.text.slice(0, 200)}`;
  let duplicate = false;
  if (leadKind) {
    try {
      const l = (await rpc('server_email_lead', { p: { from, name: displayName(m.from), subject: m.subject, body: m.text.split(/\n(?:>|On .{0,120}wrote:|-- ?\n|_{5,})/)[0]!.slice(0, 3000), inbox: local, ref } as unknown as Json }, SR)) as unknown as { duplicate?: boolean } | null;
      duplicate = !!l?.duplicate;
    } catch (e) { console.error('inbound email lead', e instanceof Error ? e.message.slice(0, 200) : 'failed'); }
  }
  // REQ-1145: every inbox that makes a lead is answered too (it was help@ only): 1. the instant "we got it" email (the REQ-1104
  // confirmation, once a day), 2. the answer below, 3. the lead above and the 6780 watch. A message seen before gets nothing.
  if (duplicate) return NextResponse.json({ handled: true, status: 'duplicate' });
  // REQ-1374: an owner of ours gets the owner list's answer, or their own next step; never the renters' answer
  const said = m.text.split(/\n(?:>|On .{0,120}wrote:|-- ?\n|_{5,})/)[0]!.trim();
  const own = ownerReply(said);
  const owner = (await rpc('server_owner_email_answer' as never, { p: { email: from.toLowerCase(), subject: m.subject.replace(/^(re|fwd?):\s*/i, '').slice(0, 200), ref,
    ...(own?.kind === 'answer' ? { answer: own.text } : own ? { next: true } : {}) } } as never, SR).catch((e: unknown) => { console.error('owner email answer', e instanceof Error ? e.message.slice(0, 200) : 'failed'); return null; })) as unknown as { owner: boolean; answered: boolean } | null;
  if (owner?.answered) return NextResponse.json({ handled: true, status: 'owner answered' });
  const ack = await inboundAck('email', from, displayName(m.from) || null, `${m.subject}\n${m.text.slice(0, 800)}`);
  if ((!answered || (owner?.owner && leadKind)) && !ack.answer) return NextResponse.json({ handled: true, status: 'lead' });
  // the question: the subject and the new part of the message (quoted replies and signatures cut)
  const body = m.text.split(/\n(?:>|On .{0,120}wrote:|-- ?\n|_{5,})/)[0]!.slice(0, 1500);
  // REQ-732: the email is accepted at once. The server's own model takes as long as it needs, then its answer goes out as a
  // separate CarmaCars email (renter_auto_reply_email, 5587); a question it cannot answer, or a model that fails, is a To do for
  // staff (server_auto_reply_record), as before. Nothing waits inside the sender's mail session.
  const question = `${m.subject}\n${body}`.trim();
  const sender = from.toLowerCase();
  after(async () => {
    try {
      const o = await autoReply('email', sender, question);
      const text = o.status === 'sent' && o.answer ? o.answer : o.handoff_text ?? null;
      if (!text) return;
      await rpc('server_auto_reply_email_send', { p: { to: sender, subject: m.subject.replace(/^(re|fwd?):\s*/i, '').slice(0, 200), answer: text, ref } as unknown as Json }, SR);
    } catch (e) { console.error('inbound email auto-reply', e instanceof Error ? e.message.slice(0, 200) : 'failed'); }
  });
  return NextResponse.json({ handled: true, status: 'accepted' });
}
