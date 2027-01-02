import { after, NextResponse } from 'next/server';
import type { Json } from '@/lib/db/types';
import { rpc } from '@/lib/db/repo';
import { jobAuthorized, turoGmailAuthorized } from '@/server/job-auth';
import { parseMime, plainAddress } from '@/features/turo/email';
import { robotEmail } from '@/features/auto-reply/faq';
import { ownerEmailAnswer } from '@/server/owner-answer';
import { receiveEtransferEmail } from '@/server/etransfer-email';
import { senderSigned } from '@/features/money/interac-dkim';
import { askInbound, displayName, hasFiles } from '@/server/inbound-ask';
import { vendorInvoiceFromEmail } from '@/server/vendor-invoice-email';

// REQ-999 (6394): every email to the company's inboxes is kept on the site (inbound_emails), card and ID numbers taken out,
// and tied by itself to its renter, owner and booking (a CC-##### number in it, or the sender's email). Staff tie the rest
// on the Unmatched list. Posted as raw MIME by the inbound router (lib/platform/inbound-email.ts, the jobs' token) before
// the automatic answers and leads, or by the Apps Script in rent@'s Gmail for the 30-day backfill (scripts/turo-gmail.gs,
// its token). REQ-1380: an email the script brings first also makes its lead and gets the usual first answer (the router's emails
// get theirs from /api/inbound/ask), only when it is new: a lead for the last two days, an answer for the last two hours, so a backfill answers nobody. A bank's e-Transfer notice also goes to etransfer_receipts (etransfer: true: the router stops there).
export const dynamic = 'force-dynamic';
const SR = { role: 'service_role' as const };
export async function POST(req: Request) {
  const routed = await jobAuthorized(req);
  if (!routed && !(await turoGmailAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  const raw = await req.text();
  if (!raw || raw.length > 3_000_000) return NextResponse.json({ ok: false, error: 'empty or too large' }, { status: 413 });
  const m = parseMime(raw);
  const from = plainAddress(m.from) || plainAddress(req.headers.get('x-envelope-from') ?? '');
  if (!from.includes('@')) return NextResponse.json({ ok: true, skipped: 'no sender' });
  const etransfer = await receiveEtransferEmail(raw, m);
  const ref = m.messageId || `${m.date?.toISOString() ?? ''}|${from}|${m.subject}`.slice(0, 300);
  const to = plainAddress(req.headers.get('x-envelope-to') ?? '');
  const automated = etransfer !== null || robotEmail(m.headers, `${m.from} ${from}`);
  const r = (await rpc('server_inbound_email_store', { p: { message_id: ref, from, name: displayName(m.from), to,
    subject: m.subject, body: m.text.slice(0, 20_000), received_at: m.date?.toISOString() ?? null,
    automated, sender_signed: await senderSigned(raw).catch(() => false) } as unknown as Json }, SR)) as unknown as { id?: string; stored?: boolean; filed_as?: string } | null;
  const age = Date.now() - (m.date?.getTime() ?? Date.now());
  const fresh = r?.stored === true && age < 2 * 864e5;
  if (r?.stored && r.id && r.filed_as === 'vendor') {
    const id = r.id;
    after(() => vendorInvoiceFromEmail(id, m, raw).catch((e) => console.error('vendor invoice by email', e instanceof Error ? e.message.slice(0, 200) : 'failed')));
  }
  // REQ-1374: a reply to an owner email arrives here (owners@ is read in the company mailbox): answered when it is new, from today
  // and from a person. What the router posts goes on to /api/inbound/ask, which answers it.
  if (!routed && fresh && !automated) {
    const owner = m.date && age < 6 * 36e5 ? await ownerEmailAnswer(from, m.subject, m.text, ref, hasFiles(raw)) : undefined;
    after(() => askInbound(m, to.toLowerCase(), from, { answer: age < 2 * 36e5, files: hasFiles(raw), owner }).catch((e) => console.error('inbound email ask', e instanceof Error ? e.message.slice(0, 200) : 'failed')));
  }
  return NextResponse.json({ ok: true, etransfer: etransfer !== null, result: r });
}
