import { NextResponse } from 'next/server';
import { jobAuthorized } from '@/server/job-auth';
import { addressOf, mimeFiles, parseMime } from '@/features/turo/email';
import { MAX_RECEIPT_BYTES } from '@/lib/platform/inbound-email';
import { takeReceiptPhotos } from '@/server/receipt-inbox';

// REQ-977 (6463, co-owner doc 2 edit 20): a receipt forwarded to receipts@in.carmacars.ca. The email forwarder Worker posts the
// raw message, up to 25 MB (streamed and signed, then sent on with the jobs' token by /api/inbound/email). Only a known active staff member's own
// address is taken: its photos and PDFs are stored under that person and wait under Expenses > Receipts sent in. The message
// itself is never stored. An unknown sender gets nothing back and nothing is kept.
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  const raw = await req.text();
  if (!raw || raw.length > MAX_RECEIPT_BYTES) return NextResponse.json({ ok: false, error: 'empty or too large' }, { status: 413 });
  const m = parseMime(raw);
  const from = addressOf(req.headers.get('x-envelope-from') || m.from);
  const r = await takeReceiptPhotos({ source: 'email', from, subject: m.subject, messageRef: m.messageId || null,
    files: mimeFiles(raw).map((f) => new Blob([f.bytes as BlobPart], { type: f.type })) });
  return NextResponse.json(r);
}
