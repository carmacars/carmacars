import { NextResponse } from 'next/server';
import { currentUser } from '@/server/portal/data';
import { googleSaveUrl, googleWalletReady } from '@/server/google-wallet';
import { env } from '@/lib/env';
import { rpc } from '@/lib/db/repo';
import { viewAs } from '@/server/view-as'; // REQ-1523: a pass is made for the renter only, never in an Admin's view
import { googleObjectId } from '@/features/wallet/google';
import { loyaltyFacts, loyaltySerial } from '@/server/wallet-card';

// "Add the stamp card to Google Wallet" (queue 240): the signed-in renter's own card. 404 until Google Wallet is set up
// (GOOGLE_WALLET_*, src/server/google-wallet.ts) or when the renter has no Rewards yet. Tapping it records the card so a
// stamp updates it (the hourly wallet job); a card the renter later removes is dropped on the next update.
export const dynamic = 'force-dynamic';
export async function GET() {
  const user = await currentUser();
  if (!user || !googleWalletReady() || (await viewAs())) return new NextResponse('Not found', { status: 404 });
  const f = await loyaltyFacts(user.id);
  if (!f) return new NextResponse('Not found', { status: 404 });
  await rpc('server_wallet_register', { p_device: googleObjectId(env().GOOGLE_WALLET_ISSUER_ID!, user.id), p_type: 'google', p_serial: loyaltySerial(user.id), p_push: '' }, { role: 'service_role' });
  return NextResponse.redirect(await googleSaveUrl(user.id, f), { status: 302, headers: { 'cache-control': 'private, no-store' } });
}
