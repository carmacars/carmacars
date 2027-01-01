import { NextResponse } from 'next/server';
import { currentUser, findBooking } from '@/server/portal/data';
import { googleSaveUrl, googleWalletReady, passFactsOf } from '@/server/wallet';
import { rpc } from '@/lib/db/repo';
import { viewAs } from '@/server/view-as'; // REQ-1523: a pass is made for the renter only, never in an Admin's view

// "Add to Google Wallet" on a confirmed booking (REQ-351, 5845): the renter's own booking, signed in. Records the pass
// (so the wallet job updates it after a change) and sends the renter to Google's save page. 404 until Google Wallet is
// set up (src/server/wallet.ts googleWalletReady).
export const dynamic = 'force-dynamic';
export async function GET(_req: Request, { params }: { params: Promise<{ number: string }> }) {
  const { number } = await params;
  const user = await currentUser();
  if (!user || !googleWalletReady() || (await viewAs())) return new NextResponse('Not found', { status: 404 });
  const b = await findBooking(user, number);
  if (!b || !['confirmed', 'on_rent'].includes(b.status)) return new NextResponse('Not found', { status: 404 });
  await rpc('server_booking_wallet_issue', { p_booking: b.id, p_platform: 'google' }, { role: 'service_role' });
  const p = await passFactsOf(b.id);
  if (!p) return new NextResponse('Not found', { status: 404 });
  return NextResponse.redirect(await googleSaveUrl(p.facts), { status: 303, headers: { 'cache-control': 'private, no-store' } });
}
