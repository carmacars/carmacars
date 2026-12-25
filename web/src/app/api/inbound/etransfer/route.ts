import { NextResponse } from 'next/server';
import { jobAuthorized, turoGmailAuthorized } from '@/server/job-auth';
import { parseMime } from '@/features/turo/email';
import { receiveEtransferEmail } from '@/server/etransfer-email';

// 5350 (REQ-038, REQ-127): the bank's e-Transfer emails ("NAME sent you $X", deposited), posted as raw MIME by the Apps
// Script in the mailbox (scripts/turo-gmail.gs, its token) or by the Worker (the jobs' token). Only the amount, the
// sender, the message, the reference and whether Interac signed the email go to the database (app.etransfer_receive),
// which matches the booking: a deposited, signed e-Transfer is recorded at once (REQ-1354), any other makes the Check
// e-Transfer for Finance. The message itself is never stored.
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!(await jobAuthorized(req)) && !(await turoGmailAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  const raw = await req.text();
  if (!raw || raw.length > 1_000_000) return NextResponse.json({ ok: false, error: 'empty or too large' }, { status: 413 });
  const r = await receiveEtransferEmail(raw, parseMime(raw));
  if (r === null) return NextResponse.json({ ok: true, skipped: 'not an e-Transfer received' });
  return NextResponse.json({ ok: true, result: r });
}
