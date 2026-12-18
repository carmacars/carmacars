import { NextResponse } from 'next/server';
import { assertAdmin } from '@/server/admin/data';
import { foreignOrigin } from '@/lib/security/same-origin';
import { runReplyProbe } from '@/server/reply-channels';

// REQ-1173: the Admin's "Run the live check" button.
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'no-store' };

export async function POST(req: Request) {
  if (foreignOrigin(req.headers.get('origin'), req.headers.get('host'), req.headers.get('sec-fetch-site'))) return NextResponse.json({ ok: false, message: 'Not permitted.' }, { status: 403, headers: H });
  try { await assertAdmin(); } catch { return NextResponse.json({ ok: false, message: 'Not permitted.' }, { status: 403, headers: H }); }
  const r = await runReplyProbe();
  return NextResponse.json({ ok: true, recorded: r.recorded }, { headers: H });
}
