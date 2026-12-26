import 'server-only';
import { onPlan, type AfterTrip } from '@/features/portal/after-trip';
import { notFound, redirect } from 'next/navigation';
import { auth, type SessionUser } from '@/lib/auth';
import { newestCopies } from '@/features/portal/document-copies';
import { siteCovers } from '@/server/car-photos';
import { rpc } from '@/lib/db/repo';
import type { BookingSummary, Doc, MyBooking, Notice, Profile } from '@/features/portal/types';
import type { RenterCoverage } from '@/features/coverage/types';
import type { Photo } from '@/lib/types';

// Reads for the renter portal. Every read runs as the signed-in user (role authenticated), so
// row-level security decides what comes back (migration 0028); nothing here uses the service role.
/** The person whose portal this is: the signed-in user, or, while an Admin views as someone, that person
 *  (src/server/view-as.ts). Admin pages use realUser(). */
export async function currentUser(): Promise<SessionUser | null> {
  const { viewAs } = await import('@/server/view-as');
  const v = await viewAs();
  return v ? { id: v.target.id, email: v.target.email } : (await auth()).currentUser();
}

/** The person actually signed in, whatever they are viewing. */
export async function realUser(): Promise<SessionUser | null> {
  return (await auth()).currentUser();
}

export async function requireUser(next = '/account'): Promise<SessionUser> {
  const u = await currentUser();
  if (!u) redirect(`/sign-in?next=${encodeURIComponent(next)}`);
  return u;
}

const as = (u: SessionUser) => ({ userId: u.id, role: 'authenticated' as const });

export async function myBookings(u: SessionUser): Promise<BookingSummary[]> {
  return ((await rpc('my_bookings', {}, as(u))) ?? []) as unknown as BookingSummary[];
}

export async function findBooking(u: SessionUser, number: string): Promise<MyBooking | null> {
  if (!/^[A-Z]{1,4}-[0-9A-Z]{1,12}$/.test(number)) return null;
  return (await rpc('my_booking', { p_number: number }, as(u))) as unknown as MyBooking | null;
}

/** The booking of the signed-in renter, or a 404 (another renter's number reads as not found). */
export async function myBooking(number: string, sub = ''): Promise<{ user: SessionUser; b: MyBooking }> {
  const n = decodeURIComponent(number);
  const user = await requireUser(`/account/bookings/${encodeURIComponent(n)}${sub ? `/${sub}` : ''}`);
  const b = await findBooking(user, n);
  if (!b) notFound();
  return { user, b };
}

/** The coverage of the renter's own booking (the coverage proof migration): the option, the proof and the card check. */
export async function myCoverage(u: SessionUser, bookingId: string): Promise<RenterCoverage> {
  return (await rpc('server_renter_coverage', { p_booking: bookingId, p_by: u.id }, { role: 'service_role' })) as unknown as RenterCoverage;
}

/** The photo of each car the renter has booked, keyed by vehicle id (migration 0152; read only). Empty when it fails:
 *  the portal then falls back to the listing's cover, then to the placeholder. */
export async function myTripPhotos(u: SessionUser): Promise<Record<string, Photo>> {
  const [mine, covers] = await Promise.all([rpc('my_trip_photos', {}, as(u)).catch(() => null) as Promise<unknown>, siteCovers()]);
  // REQ-1425: a car on the website shows the photo of its card there
  return Object.fromEntries(Object.entries((mine ?? {}) as Record<string, Photo>).map(([id, p]) => [id, covers[id] ?? p]));
}

export async function myProfile(u: SessionUser): Promise<Profile> {
  return (await rpc('my_profile', {}, as(u))) as unknown as Profile;
}
export async function myDocuments(u: SessionUser): Promise<Doc[]> {
  return newestCopies(((await rpc('my_documents', {}, as(u))) ?? []) as unknown as Doc[]);
}
export async function myNotifications(u: SessionUser, limit = 50): Promise<Notice[]> {
  return ((await rpc('my_notifications', { p_limit: limit, p_unread_only: false }, as(u))) ?? []) as unknown as Notice[];
}
/** REQ-1314: the deposit, the charges after the trip, the refunds and the payment plan (7612); null when it could not be read. */
export async function afterTrip(u: SessionUser, bookingId: string): Promise<AfterTrip | null> {
  return rpc('server_renter_after_trip', { p_booking: bookingId, p_by: u.id }, { role: 'service_role' }).then((x) => x as unknown as AfterTrip).catch(() => null);
}
/** The other trips as they are asked for now (REQ-1314): one added with a payment link and paid on a plan asks for no whole price. */
export async function askedNow(u: SessionUser, list: BookingSummary[]): Promise<BookingSummary[]> {
  return Promise.all(list.map(async (b) => {
    // the list has no link_due of its own: on rent with a payment still after the signature is exactly that (app.booking_link_due)
    if (b.status !== 'on_rent' || !b.sign_pay?.pay_after || b.booking_type === 'owner') return b;
    return onPlan({ ...b, link_due: true }, (await afterTrip(u, b.id))?.plan ?? null);
  }));
}
export async function cancellationPreview(u: SessionUser, bookingId: string) {
  return (await rpc('my_cancellation_preview', { p_booking: bookingId }, as(u))) as unknown as CancellationPreview;
}

export interface CancellationPreview {
  tier: string; status: string; start_at: string; can_cancel: boolean; refund_bps: number; received_at: string; refund_cents: number;
  refund_due_by: string | null; booking_number: string; non_refundable: boolean; retained_cents: number; booking_made_at: string;
  total_paid_cents: number; deposit_returned_cents: number; deposit_hold_to_release: boolean; reason?: string | null; message?: string | null;
}

export interface ReviewState {
  can_review: boolean; status: string;
  review: { rating: number; title: string | null; body: string | null; status: 'pending' | 'published' | 'hidden'; staff_reply: string | null; created_at: string; publish_consent: boolean } | null;
}
/** The booking's review for its renter (public.renter_review_state of 0034 checks the renter again). */
export async function reviewState(u: SessionUser, bookingId: string): Promise<ReviewState> {
  return (await rpc('renter_review_state', { p_booking: bookingId, p_by: u.id }, { role: 'service_role' })) as unknown as ReviewState;
}
