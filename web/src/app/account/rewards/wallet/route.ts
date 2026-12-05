import { NextResponse } from 'next/server';
import { currentUser, myBookings } from '@/server/portal/data';
import { buildLoyaltyPass, walletReady } from '@/server/wallet';
import { rpc } from '@/lib/db/repo';
import { type RewardsState } from '@/features/rewards/types';
import { stampsOf } from '@/features/loyalty/stamps';
import { env } from '@/lib/env';

// "Add the stamp card to Apple Wallet" (queue 240): the signed-in renter's own card. 404 until Apple Wallet is set up
// (the five WALLET_* values, src/server/wallet.ts) or when the renter has no Rewards yet.
export const dynamic = 'force-dynamic';
export async function GET() {
  const user = await currentUser();
  if (!user || !walletReady()) return new NextResponse('Not found', { status: 404 });
  const r = await rpc('my_rewards', {}, { role: 'authenticated', userId: user.id }).then((x) => x as unknown as RewardsState).catch(() => null);
  if (!r?.enabled || !r.renter) return new NextResponse('Not found', { status: 404 });
  const trips = (await myBookings(user).catch(() => [])).filter((b) => b.status === 'closed' && b.booking_type !== 'owner').length;
  const st = stampsOf(trips);
  const pass = await buildLoyaltyPass({ serial: `loyalty-${user.id}`, name: 'CarmaCars', tier: r.tier.name, stamps: st.onCard, of: st.of, row: st.row, points: r.balance,
    referralUrl: r.referral_url, site: env().NEXT_PUBLIC_APP_URL });
  return new NextResponse(pass as unknown as BodyInit, { headers: { 'content-type': 'application/vnd.apple.pkpass', 'content-disposition': 'attachment; filename="carmacars-stamp-card.pkpass"', 'cache-control': 'private, no-store' } });
}
