import { NextResponse } from 'next/server';
import { readToken } from '@/server/links';
import { buildOwnerPass, walletReady } from '@/server/wallet';
import { appleToken, appleWebService, ownerPassFacts, ownerSerial } from '@/server/wallet-card';

// REQ-780: the owner's earnings pass, opened from the app by a five minute link (owner.wallet). A snapshot: this month's
// earnings and each car as of now, fetched again by the phone after each statement change (7182). Not an owner account, or
// the month cannot be worked out: 404.
export const dynamic = 'force-dynamic';
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await readToken<{ u: string; e: string }>('wallet-owner', token);
  if (!t || !walletReady()) return new NextResponse('Not found', { status: 404 });
  const f = await ownerPassFacts({ id: t.u, email: t.e });
  if (!f) return new NextResponse('Not found', { status: 404 });
  const pass = await buildOwnerPass(f, { url: appleWebService(), token: await appleToken(ownerSerial(t.u)) });
  return new NextResponse(pass as unknown as BodyInit, { headers: { 'content-type': 'application/vnd.apple.pkpass', 'content-disposition': 'attachment; filename="carmacars-owner-earnings.pkpass"', 'cache-control': 'private, no-store' } });
}
