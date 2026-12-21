import { NextResponse } from 'next/server';
import { rpc } from '@/lib/db/repo';
import { env } from '@/lib/env';
import { buildLoyaltyPass, walletReady } from '@/server/wallet';
import { appleAuthorized, appleToken, appleWebService, loyaltyFacts, userOfSerial } from '@/server/wallet-card';

// Apple's pass web service (queue 240): the newest stamp card for a serial. 304 when nothing changed since the phone's copy.
export const dynamic = 'force-dynamic';
export async function GET(req: Request, { params }: { params: Promise<{ type: string; serial: string }> }) {
  const { type, serial } = await params;
  const user = userOfSerial(serial);
  if (!walletReady() || type !== env().WALLET_PASS_TYPE_ID || !user) return new NextResponse('Not found', { status: 404 });
  if (!(await appleAuthorized(req, serial))) return new NextResponse('Unauthorized', { status: 401 });
  const st = (await rpc('server_wallet_card_state', { p_serial: serial }, { role: 'service_role' })) as { updated: number } | null;
  const updated = (st?.updated ?? 0) * 1000;
  const since = Date.parse(req.headers.get('if-modified-since') ?? '');
  if (updated && Number.isFinite(since) && since >= updated) return new NextResponse(null, { status: 304 });
  const f = await loyaltyFacts(user);
  if (!f) return new NextResponse('Not found', { status: 404 });
  const pass = await buildLoyaltyPass(f, { url: appleWebService(), token: await appleToken(serial) });
  const headers: Record<string, string> = { 'content-type': 'application/vnd.apple.pkpass', 'cache-control': 'no-store' };
  if (updated) headers['last-modified'] = new Date(updated).toUTCString();
  return new NextResponse(pass as unknown as BodyInit, { headers });
}
