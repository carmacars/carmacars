import { NextResponse } from 'next/server';
import { readToken } from '@/server/links';
import { findBooking } from '@/server/portal/data';
import { buildPass, walletReady } from '@/server/wallet';
import { env } from '@/lib/env';
import { getSettings } from '@/lib/site';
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
  const s = await getSettings().catch(() => null);
  const pass = await buildPass({ number: b.booking_number, car: `${b.vehicle_year} ${b.vehicle_make} ${b.vehicle_model}`, pickup: b.pickup_at, ret: b.return_at,
    place: b.pickup_place ?? 'CarmaCars', returnPlace: b.return_place, phone: s?.phone_display ?? s?.phone ?? null, site: env().NEXT_PUBLIC_APP_URL });
  return new NextResponse(pass as unknown as BodyInit, { headers: { 'content-type': 'application/vnd.apple.pkpass', 'content-disposition': `attachment; filename="${b.booking_number}.pkpass"`, 'cache-control': 'private, no-store' } });
}
