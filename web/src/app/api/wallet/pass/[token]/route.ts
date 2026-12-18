import { NextResponse } from 'next/server';
import { readToken } from '@/server/links';
import { walletReady } from '@/server/wallet';
import { kindPass } from '@/server/wallet-kinds';
import { PASS_KINDS, type PassKind } from '@/server/wallet-card';

// REQ-1179/1180: the app's "Add to Apple Wallet" for the Sales commissions, Admin, incident and tracker passes, opened from a
// five minute link (me.pass). The token names the account and the kind; roles are checked again when the pass is built.
export const dynamic = 'force-dynamic';
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await readToken<{ u: string; k: string }>('wallet-pass', token);
  if (!t || !walletReady() || !(PASS_KINDS as readonly string[]).includes(t.k)) return new NextResponse('Not found', { status: 404 });
  const pass = await kindPass(t.k as PassKind, t.u);
  if (!pass) return new NextResponse('Not found', { status: 404 });
  return new NextResponse(pass as unknown as BodyInit, { headers: { 'content-type': 'application/vnd.apple.pkpass', 'content-disposition': `attachment; filename="carmacars-${t.k}.pkpass"`, 'cache-control': 'private, no-store' } });
}
