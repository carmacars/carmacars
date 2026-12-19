import { NextResponse } from 'next/server';
import { rpc } from '@/lib/db/repo';
import { readToken } from '@/server/links';
import { findBooking } from '@/server/portal/data';
import { buildPass, passFactsOf, walletReady } from '@/server/wallet';
import type { SessionUser } from '@/lib/auth';

// REQ-777: the native app's "Add to Apple Wallet". The app asks /api/m/v1 for a five minute link (trip.wallet) and opens it
// in the phone's browser, which has no session: the token names the booking and the renter, and the booking is read as
// that renter, so another renter's number is a 404 here as on the site (../../../account/bookings/[number]/wallet).
export const dynamic = 'force-dynamic';
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await readToken<{ n: string; u: string; e: string }>('wallet-trip', token);
  if (!t || !walletReady()) return new NextResponse('Not found', { status: 404 });
  const b = await findBooking({ id: t.u, email: t.e } as SessionUser, t.n);
  if (!b || !['confirmed', 'on_rent'].includes(b.status)) return new NextResponse('Not found', { status: 404 });
  // REQ-351/1179: the pass is made from the database's facts (with the renter's Rewards tier) and carries its own token, so the phone gets it again after a change
  const issued = (await rpc('server_booking_wallet_issue', { p_booking: b.id, p_platform: 'apple' }, { role: 'service_role' }).catch(() => null)) as unknown as { auth_token?: string } | null;
  const p = await passFactsOf(b.id);
  if (!p) return new NextResponse('Not found', { status: 404 });
  const pass = await buildPass(p.facts, issued?.auth_token);
  return new NextResponse(pass as unknown as BodyInit, { headers: { 'content-type': 'application/vnd.apple.pkpass', 'content-disposition': `attachment; filename="${b.booking_number}.pkpass"`, 'cache-control': 'private, no-store' } });
}
