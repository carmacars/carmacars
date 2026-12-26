import { NextResponse } from 'next/server';
import { jobAuthorized } from '@/server/job-auth';
import { parseMime, plainAddress } from '@/features/turo/email';
import { askInbound, hasFiles } from '@/server/inbound-ask';

// AI auto-replies by email (release 36, migration 2110). The Worker's email handler (custom-worker.ts) posts each email sent
// to in.carmacars.ca that is not for trips@ here first, as raw MIME with the jobs' token. 404: not one of the inboxes of
// Program settings auto_reply_email_inboxes (the Worker then gives it to the Turo reader, as before). 200: handled, at once.
// REQ-732: the answer is not sent back inside the sender's mail session; it goes out later as its own email
// (renter_auto_reply_email). Robots, lists, bounces and our own addresses never get an answer. The message itself is never stored.
export const dynamic = 'force-dynamic';
const MAX = 1_000_000;

export async function POST(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  const raw = await req.text();
  if (!raw || raw.length > MAX) return NextResponse.json({ handled: true, error: 'empty or too large' });
  const m = parseMime(raw);
  // REQ-1412: the sender is who the email is from. The envelope is often a bounce address (billing and help desk mail), which
  // made leads named after bounce addresses; it is still checked for being automatic.
  const envelope = plainAddress(req.headers.get('x-envelope-from') ?? '');
  const r = await askInbound(m, plainAddress(req.headers.get('x-envelope-to') ?? '').toLowerCase(), plainAddress(m.from) || envelope, { files: hasFiles(raw), envelope });
  return r ? NextResponse.json({ handled: true, ...r }) : NextResponse.json({ handled: false }, { status: 404 });
}
