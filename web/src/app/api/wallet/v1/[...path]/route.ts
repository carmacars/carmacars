import { NextResponse } from 'next/server';
import { rpc } from '@/lib/db/repo';
import { env } from '@/lib/env';
import { buildPass, passFactsOf, walletReady } from '@/server/wallet';
import { applePassToken, parseWalletCall, sinceOf, tagOf } from '@/features/wallet/webservice';

// Apple's PassKit web service (REQ-351, 5845; src/features/wallet/webservice.ts lists the calls). A pass is found by its
// serial and its own token (public.server_booking_wallet_check compares them in the database); a wrong token is 401. Nothing
// here answers before Apple Wallet is set up.
export const dynamic = 'force-dynamic';
const SR = { role: 'service_role' as const };
const empty = (status: number) => new NextResponse(null, { status, headers: { 'cache-control': 'no-store' } });

async function handle(req: Request, params: Promise<{ path: string[] }>): Promise<Response> {
  if (!walletReady()) return empty(404);
  const call = parseWalletCall(req.method, (await params).path ?? []);
  if (!call || ('passType' in call && call.passType !== env().WALLET_PASS_TYPE_ID)) return empty(404);
  if (call.kind === 'log') return empty(200);
  if (call.kind === 'serials') {
    const r = (await rpc('server_booking_wallet_serials', { p_device: call.device, p_since: sinceOf(new URL(req.url).searchParams.get('passesUpdatedSince')) as string }, SR)) as unknown as { serials: string[]; last: string | null };
    if (!r?.serials?.length) return empty(204);
    return NextResponse.json({ serialNumbers: r.serials, lastUpdated: tagOf(r.last) });
  }
  const token = applePassToken(req.headers.get('authorization'));
  if (!token) return empty(401);
  if (call.kind === 'register' || call.kind === 'unregister') {
    if (call.kind === 'unregister') return empty((await rpc('server_booking_wallet_unregister', { p_serial: call.serial, p_token: token, p_device: call.device }, SR)) === 'ok' ? 200 : 401);
    const body = (await req.json().catch(() => null)) as { pushToken?: unknown } | null;
    if (typeof body?.pushToken !== 'string' || !body.pushToken) return empty(400);
    const r = await rpc('server_booking_wallet_register', { p_serial: call.serial, p_token: token, p_device: call.device, p_push: body.pushToken }, SR);
    return empty(r === 'created' ? 201 : r === 'exists' ? 200 : 401);
  }
  const pass = (await rpc('server_booking_wallet_check', { p_serial: call.serial, p_token: token }, SR)) as unknown as { booking_id: string; changed_at: string } | null;
  if (!pass) return empty(401);
  const changed = new Date(pass.changed_at);
  const since = req.headers.get('if-modified-since');
  if (since && Math.floor(changed.getTime() / 1000) <= Math.floor(new Date(since).getTime() / 1000)) return empty(304);
  const p = await passFactsOf(pass.booking_id);
  if (!p) return empty(404);
  const bytes = await buildPass(p.facts, token);
  return new NextResponse(bytes as unknown as BodyInit, { headers: { 'content-type': 'application/vnd.apple.pkpass', 'last-modified': changed.toUTCString(), 'cache-control': 'no-store' } });
}

type Ctx = { params: Promise<{ path: string[] }> };
export const GET = (req: Request, { params }: Ctx) => handle(req, params);
export const POST = (req: Request, { params }: Ctx) => handle(req, params);
export const DELETE = (req: Request, { params }: Ctx) => handle(req, params);
