import { NextResponse } from 'next/server';
import { jobAuthorized } from '@/server/job-auth';
import { mimeFiles } from '@/features/turo/email';
import { claimedSender, signedSender } from '@/features/money/interac-dkim';
import { MAX_RECEIPT_BYTES } from '@/lib/platform/inbound-email';
import { mayTakeTickets, takeTicketFiles } from '@/server/ticket-intake';

// REQ-1552 (8034): a ticket or camera notice sent to tickets@in.carmacars.ca, streamed and signed like a receipt. Only an active
// staff member's own address or a sender on the Admin's list (Program settings) is taken; anyone else, or while it is off:
// nothing is kept and nothing is answered. The message itself is never stored, only its PDFs and photos; the notices job reads them.
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  const raw = await req.text();
  if (!raw || raw.length > MAX_RECEIPT_BYTES) return NextResponse.json({ ok: false, error: 'empty or too large' }, { status: 413 });
  // a staff or listed address counts only when its own domain signed the message (DKIM): an envelope can say anything
  const said = claimedSender(raw);
  if (!said || !(await mayTakeTickets({ source: 'email', from: said })).ok) return NextResponse.json({ ok: false, reason: 'not_taken' });
  const from = await signedSender(raw).catch(() => null);
  if (!from) return NextResponse.json({ ok: false, reason: 'not_signed' });
  const files = mimeFiles(raw);
  // not the logos of a signature, unless a small picture is all there is
  const big = files.filter((f) => f.type === 'application/pdf' || f.bytes.length > 60_000);
  const r = await takeTicketFiles({ source: 'email', from, files: (big.length ? big : files).map((f) => f.bytes) });
  return NextResponse.json(r);
}
