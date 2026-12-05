import { NextResponse } from 'next/server';
import { currentUser } from '@/server/portal/data';
import { buildLoyaltyPass, walletReady } from '@/server/wallet';
import { appleToken, appleWebService, loyaltyFacts } from '@/server/wallet-card';

// "Add the stamp card to Apple Wallet" (queue 240): the signed-in renter's own card, with Apple's pass web service so the
// stamps update on the phone by themselves. 404 until Apple Wallet is set up (the five WALLET_* values, src/server/wallet.ts)
// or when the renter has no Rewards yet.
export const dynamic = 'force-dynamic';
export async function GET() {
  const user = await currentUser();
  if (!user || !walletReady()) return new NextResponse('Not found', { status: 404 });
  const f = await loyaltyFacts(user.id);
  if (!f) return new NextResponse('Not found', { status: 404 });
  const pass = await buildLoyaltyPass(f, { url: appleWebService(), token: await appleToken(f.serial) });
  return new NextResponse(pass as unknown as BodyInit, { headers: { 'content-type': 'application/vnd.apple.pkpass', 'content-disposition': 'attachment; filename="carmacars-stamp-card.pkpass"', 'cache-control': 'private, no-store' } });
}
