import { NextResponse } from 'next/server';
import type { Json } from '@/lib/db/types';
import { rpc } from '@/lib/db/repo';
import { jobAuthorized, turoGmailAuthorized } from '@/server/job-auth';
import { parseMime, plainAddress } from '@/features/turo/email';
import { robotEmail } from '@/features/auto-reply/faq';
import { ownerEmailAnswer } from '@/server/owner-answer';
import { receiveEtransferEmail } from '@/server/etransfer-email';

// REQ-999 (6394): every email to the company's inboxes is kept on the site (inbound_emails), card and ID numbers taken out,
// and tied by itself to its renter, owner and booking (a CC-##### number in it, or the sender's email). Staff tie the rest
// on the Unmatched list. Posted as raw MIME by the inbound router (lib/platform/inbound-email.ts, the jobs' token) before
// the automatic answers and leads, or by the Apps Script in rent@'s Gmail for the 30-day backfill (scripts/turo-gmail.gs,
// its token). A bank's e-Transfer notice also goes to etransfer_receipts (etransfer: true: the router stops there).
export const dynamic = 'force-dynamic';
const SR = { role: 'service_role' as const };
/** "Sam Lee <sam@x.com>" gives "Sam Lee"; a bare address gives nothing. */
const displayName = (from: string) => { const n = /^\s*"?([^"<@]+?)"?\s*</.exec(from)?.[1]?.trim(); return n && n.length > 1 ? n.slice(0, 120) : ''; };

export async function POST(req: Request) {
  const job = await jobAuthorized(req);
  if (!job && !(await turoGmailAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  const raw = await req.text();
  if (!raw || raw.length > 3_000_000) return NextResponse.json({ ok: false, error: 'empty or too large' }, { status: 413 });
  const m = parseMime(raw);
  const from = plainAddress(m.from) || plainAddress(req.headers.get('x-envelope-from') ?? '');
  if (!from.includes('@')) return NextResponse.json({ ok: true, skipped: 'no sender' });
  const etransfer = await receiveEtransferEmail(raw, m);
  const ref = m.messageId || `${m.date?.toISOString() ?? ''}|${from}|${m.subject}`.slice(0, 300);
  const r = await rpc('server_inbound_email_store', { p: { message_id: ref, from, name: displayName(m.from), to: plainAddress(req.headers.get('x-envelope-to') ?? ''),
    subject: m.subject, body: m.text.slice(0, 20_000), received_at: m.date?.toISOString() ?? null,
    automated: etransfer !== null || robotEmail(m.headers, `${m.from} ${from}`) } as unknown as Json }, SR);
  // REQ-1374: a reply to an owner email arrives here (owners@ is read in the company mailbox): answered when it is new, from today
  // and from a person. What the router posts goes on to /api/inbound/ask, which answers it.
  if (!job && etransfer === null && (r as { stored?: boolean } | null)?.stored && m.date && Date.now() - m.date.getTime() < 6 * 3_600_000 && !robotEmail(m.headers, `${m.from} ${from}`))
    await ownerEmailAnswer(from, m.subject, m.text, ref, /\b(?:file)?name\*?\s*=/i.test(raw));
  return NextResponse.json({ ok: true, etransfer: etransfer !== null, result: r });
}
