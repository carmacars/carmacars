import { NextResponse } from 'next/server';
import { foreignOrigin } from '@/lib/security/same-origin';
import { MAX_PHOTO_BYTES, UUID } from '@/features/returns/claim';
import { takeTicketFiles } from '@/server/ticket-intake';

// REQ-1552 (8034): the renter's photo of a parking ticket left on the car, from the return page by the booking's link (no
// sign-in: the link is the key). Apart from the report: whatever happens here, the return goes on. Read later by the notices job.
export const dynamic = 'force-dynamic';
const no = (message: string, status: number) => NextResponse.json({ ok: false, message }, { status });

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  if (foreignOrigin(req.headers.get('origin'), req.headers.get('host'), req.headers.get('sec-fetch-site'))) return no('Not permitted.', 403);
  const { token } = await params;
  if (!UUID.test(token)) return no('This link is not valid.', 404);
  const file = (await req.formData().catch(() => null))?.get('file');
  if (!(file instanceof Blob) || file.size === 0 || file.size > MAX_PHOTO_BYTES) return no('The photo must be under 8 MB.', 400);
  const r = await takeTicketFiles({ source: 'return', token, files: [new Uint8Array(await file.arrayBuffer())] }).catch(() => null);
  if (!r) return no('The photo could not be sent. Try again.', 500);
  if (!r.ok) return no(r.reason === 'no_file' ? 'That file is not a photo.' : r.reason === 'too_many' ? 'We have your photos.' : 'The photo could not be taken here.', 409);
  return NextResponse.json({ ok: true }, { headers: { 'cache-control': 'no-store' } });
}
