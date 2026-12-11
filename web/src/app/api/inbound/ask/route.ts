import { after, NextResponse } from 'next/server';
import type { Json } from '@/lib/db/types';
import { rpc } from '@/lib/db/repo';
import { jobAuthorized } from '@/server/job-auth';
import { parseMime, plainAddress } from '@/features/turo/email';
import { robotEmail } from '@/features/auto-reply/faq';
import { autoReply } from '@/server/auto-reply';

// AI auto-replies by email (release 36, migration 2110). The Worker's email handler (custom-worker.ts) posts each email sent
// to in.carmacars.ca that is not for trips@ here first, as raw MIME with the jobs' token. 404: not one of the inboxes of
// Program settings auto_reply_email_inboxes (the Worker then gives it to the Turo reader, as before). 200: handled, at once.
// REQ-732: the answer is not sent back inside the sender's mail session; it goes out later as its own email
// (renter_auto_reply_email). Robots, lists, bounces and our own addresses never get an answer. The message itself is never stored.
export const dynamic = 'force-dynamic';
const SR = { role: 'service_role' as const };
const MAX = 1_000_000;

export async function POST(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  const to = plainAddress(req.headers.get('x-envelope-to') ?? '').toLowerCase();
  const inboxes = ((await rpc('server_auto_reply_inboxes', {}, SR).catch(() => null)) as unknown as string[] | null) ?? [];
  const local = to.split('@')[0] ?? '';
  if (!to || !inboxes.includes(local)) return NextResponse.json({ handled: false }, { status: 404 });
  const raw = await req.text();
  if (!raw || raw.length > MAX) return NextResponse.json({ handled: true, error: 'empty or too large' });
  const m = parseMime(raw);
  const from = plainAddress(req.headers.get('x-envelope-from') ?? '') || plainAddress(m.from);
  if (!from || robotEmail(m.headers, `${m.from} ${from}`)) return NextResponse.json({ handled: true, skipped: 'automatic or our own' });
  // the question: the subject and the new part of the message (quoted replies and signatures cut)
  const body = m.text.split(/\n(?:>|On .{0,120}wrote:|-- ?\n|_{5,})/)[0]!.slice(0, 1500);
  // REQ-732: the email is accepted at once. The server's own model takes as long as it needs, then its answer goes out as a
  // separate CarmaCars email (renter_auto_reply_email, 5587); a question it cannot answer, or a model that fails, is a To do for
  // staff (server_auto_reply_record), as before. Nothing waits inside the sender's mail session.
  const question = `${m.subject}\n${body}`.trim();
  const sender = from.toLowerCase();
  const ref = m.messageId || `${m.subject}|${body.slice(0, 200)}`;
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
