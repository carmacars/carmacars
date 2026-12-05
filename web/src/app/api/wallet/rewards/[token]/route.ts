import { NextResponse } from 'next/server';
import { readToken } from '@/server/links';
import { buildLoyaltyPass, walletReady } from '@/server/wallet';
import { appleToken, appleWebService, loyaltyFacts } from '@/server/wallet-card';

// REQ-780: the native app's "Add the stamp card to Apple Wallet". The app asks /api/m/v1 for a five minute link
// (me.rewardsWallet) and opens it in the phone's browser, which has no session: the token names the renter. The card is
// the one the website gives (../../../account/rewards/wallet), with Apple's pass web service so stamps update by themselves.
export const dynamic = 'force-dynamic';
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await readToken<{ u: string }>('wallet-rewards', token);
  if (!t || !walletReady()) return new NextResponse('Not found', { status: 404 });
  const f = await loyaltyFacts(t.u);
  if (!f) return new NextResponse('Not found', { status: 404 });
  const pass = await buildLoyaltyPass(f, { url: appleWebService(), token: await appleToken(f.serial) });
  return new NextResponse(pass as unknown as BodyInit, { headers: { 'content-type': 'application/vnd.apple.pkpass', 'content-disposition': 'attachment; filename="carmacars-stamp-card.pkpass"', 'cache-control': 'private, no-store' } });
}
