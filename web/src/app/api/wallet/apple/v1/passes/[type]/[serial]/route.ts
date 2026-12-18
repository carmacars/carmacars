import { NextResponse } from 'next/server';
import { rpc } from '@/lib/db/repo';
import { env } from '@/lib/env';
import { buildLoyaltyPass, buildOwnerPass, walletReady } from '@/server/wallet';
import { appleAuthorized, appleToken, appleWebService, loyaltyFacts, ownerOfSerial, ownerPassFacts, passOfSerial, userOfSerial } from '@/server/wallet-card';
import { kindPass } from '@/server/wallet-kinds';

// Apple's pass web service (queue 240): the newest stamp card, or owner earnings pass (REQ-780), for a serial. 304 when nothing changed since the phone's copy.
export const dynamic = 'force-dynamic';
export async function GET(req: Request, { params }: { params: Promise<{ type: string; serial: string }> }) {
  const { type, serial } = await params;
  const user = userOfSerial(serial), owner = ownerOfSerial(serial), kind = passOfSerial(serial);
  if (!walletReady() || type !== env().WALLET_PASS_TYPE_ID || !(user || owner || kind)) return new NextResponse('Not found', { status: 404 });
  if (!(await appleAuthorized(req, serial))) return new NextResponse('Unauthorized', { status: 401 });
  const st = (await rpc('server_wallet_card_state', { p_serial: serial }, { role: 'service_role' })) as { updated: number } | null;
  const updated = (st?.updated ?? 0) * 1000;
  const since = Date.parse(req.headers.get('if-modified-since') ?? '');
  if (updated && Number.isFinite(since) && since >= updated) return new NextResponse(null, { status: 304 });
  const ws = { url: appleWebService(), token: await appleToken(serial) };
  let pass: Uint8Array | null;
  if (kind) {
    pass = await kindPass(kind.kind, kind.userId);
    if (!pass) return new NextResponse('Not found', { status: 404 });
  } else if (owner) {
    const f = await ownerPassFacts({ id: owner, email: '' });
    if (!f) return new NextResponse('Not found', { status: 404 });
    pass = await buildOwnerPass(f, ws);
  } else {
    const f = await loyaltyFacts(user!);
    if (!f) return new NextResponse('Not found', { status: 404 });
    pass = await buildLoyaltyPass(f, ws);
  }
  const headers: Record<string, string> = { 'content-type': 'application/vnd.apple.pkpass', 'cache-control': 'no-store' };
  if (updated) headers['last-modified'] = new Date(updated).toUTCString();
  return new NextResponse(pass as unknown as BodyInit, { headers });
}
