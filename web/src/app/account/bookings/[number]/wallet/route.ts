import { NextResponse } from 'next/server';
import { currentUser, findBooking } from '@/server/portal/data';
import { buildPass, passFactsOf, walletReady } from '@/server/wallet';
import { rpc } from '@/lib/db/repo';
import { viewAs } from '@/server/view-as'; // REQ-1523: a pass is made for the renter only, never in an Admin's view

// "Add to Apple Wallet" on a confirmed booking (Release 22): the renter's own booking, signed in. 404 until Apple Wallet
// is set up (src/server/wallet.ts). REQ-351 (5845): the pass carries its own token, so the phone gets the pass again
// after a booking change (/api/wallet).
export const dynamic = 'force-dynamic';
export async function GET(_req: Request, { params }: { params: Promise<{ number: string }> }) {
  const { number } = await params;
  const user = await currentUser();
  if (!user || !walletReady() || (await viewAs())) return new NextResponse('Not found', { status: 404 });
  const b = await findBooking(user, number);
  if (!b || !['confirmed', 'on_rent'].includes(b.status)) return new NextResponse('Not found', { status: 404 });
  // REQ-351/1179: the pass is made from the database's facts (with the renter's Rewards tier) and carries its own token, so the phone gets it again after a change
  const issued = (await rpc('server_booking_wallet_issue', { p_booking: b.id, p_platform: 'apple' }, { role: 'service_role' }).catch(() => null)) as unknown as { auth_token?: string } | null;
  const p = await passFactsOf(b.id);
  if (!p) return new NextResponse('Not found', { status: 404 });
  const pass = await buildPass(p.facts, issued?.auth_token);
  return new NextResponse(pass as unknown as BodyInit, { headers: { 'content-type': 'application/vnd.apple.pkpass', 'content-disposition': `attachment; filename="${b.booking_number}.pkpass"`, 'cache-control': 'private, no-store' } });
}
