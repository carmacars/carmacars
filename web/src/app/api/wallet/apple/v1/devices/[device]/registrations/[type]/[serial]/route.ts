import { NextResponse } from 'next/server';
import { rpc } from '@/lib/db/repo';
import { env } from '@/lib/env';
import { appleAuthorized, ownerOfSerial, userOfSerial } from '@/server/wallet-card';
import { walletReady } from '@/server/wallet';

// Apple's pass web service (queue 240), registration: a phone that added the stamp card or the owner pass (REQ-780) says it wants updates (POST, with
// its push token) or no longer does (DELETE). Every call carries "Authorization: ApplePass <token>" (src/server/wallet-card.ts).
export const dynamic = 'force-dynamic';
type P = { params: Promise<{ device: string; type: string; serial: string }> };

async function gate(req: Request, p: P['params']) {
  const { device, type, serial } = await p;
  if (!walletReady() || type !== env().WALLET_PASS_TYPE_ID || !(userOfSerial(serial) || ownerOfSerial(serial))) return { res: new NextResponse('Not found', { status: 404 }) } as const;
  if (!(await appleAuthorized(req, serial))) return { res: new NextResponse('Unauthorized', { status: 401 }) } as const;
  return { device, type, serial } as const;
}

export async function POST(req: Request, { params }: P) {
  const g = await gate(req, params);
  if ('res' in g) return g.res;
  const body = (await req.json().catch(() => null)) as { pushToken?: unknown } | null;
  const push = typeof body?.pushToken === 'string' && /^[0-9a-fA-F]{16,200}$/.test(body.pushToken) ? body.pushToken : null;
  if (!push) return new NextResponse('Bad request', { status: 400 });
  await rpc('server_wallet_register', { p_device: g.device.slice(0, 80), p_type: g.type, p_serial: g.serial, p_push: push }, { role: 'service_role' });
  return new NextResponse(null, { status: 201 });
}

export async function DELETE(req: Request, { params }: P) {
  const g = await gate(req, params);
  if ('res' in g) return g.res;
  await rpc('server_wallet_unregister', { p_device: g.device.slice(0, 80), p_type: g.type, p_serial: g.serial }, { role: 'service_role' });
  return new NextResponse(null, { status: 200 });
}
