import { NextResponse } from 'next/server';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { jobAuthorized, turoGmailAuthorized } from '@/server/job-auth';
import { parseMime } from '@/features/turo/email';
import { parseEtransferNotice, senderChecked } from '@/features/money/etransfer-notice';

// 5350 (REQ-038, REQ-127): the bank's e-Transfer emails ("NAME sent you $X", deposited), posted as raw MIME by the Apps
// Script in the mailbox (scripts/turo-gmail.gs, its token) or by the Worker (the jobs' token). Only the amount, the
// sender, the message, the reference and whether Google checked the sender go to the database (app.etransfer_receive),
// which matches the booking and makes the Check e-Transfer for Finance. Nothing is recorded without Finance's tap. The
// message itself is never stored.
export const dynamic = 'force-dynamic';
const SR = { role: 'service_role' as const };

export async function POST(req: Request) {
  if (!(await jobAuthorized(req)) && !(await turoGmailAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  const raw = await req.text();
  if (!raw || raw.length > 1_000_000) return NextResponse.json({ ok: false, error: 'empty or too large' }, { status: 413 });
  const m = parseMime(raw);
  const body = m.text || m.html.replace(/<br\s*\/?>|<\/p>|<\/div>|<\/tr>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
  const n = parseEtransferNotice(m.subject, body);
  if (!n) return NextResponse.json({ ok: true, skipped: 'not an e-Transfer received' });
  const ref = m.messageId || `${m.date?.toISOString() ?? ''}|${n.amount_cents}|${n.bank_reference ?? ''}|${n.sender_name ?? ''}`;
  const r = await rpc('server_etransfer_receive', { p: { source: 'bank_email', ref: ref.slice(0, 200), ...n, sent_at: m.date?.toISOString() ?? null,
    verified: senderChecked(raw) } as unknown as Json }, SR);
  return NextResponse.json({ ok: true, result: r });
}
