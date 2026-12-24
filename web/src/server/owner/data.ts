import 'server-only';
import { cache } from 'react';
import { notFound, redirect } from 'next/navigation';
import type { SessionUser } from '@/lib/auth';
import { DbError, rpc } from '@/lib/db/repo';
import { currentUser } from '@/server/portal/data';
import type { OwnerBooking, OwnerDoc, OwnerForm, OwnerHome, OwnerInvoice, OwnerMonthToDate, OwnerStatement } from '@/features/owner/types';
import type { Photo } from '@/lib/types';
import { getFleet } from '@/lib/site';
import { liveStatus, monthStats, type Live, type MonthStat } from '@/features/owner/insights';
import type { FeeBreakdown } from '@/features/owner-fees/model';
import { HISTORY_PAGE, historyOffset, type HistoryQuery, type RentalHistory } from '@/features/owner/history';
import type { OwnerEarnings } from '@/features/car-earnings/model';

// Reads for the owner portal (migration 0029). The portal functions take the signed-in user's id and
// answer only for an active owner account (app.portal_owner_id); the service role calls them because
// the app schema is not exposed. Nothing here trusts an id from the browser without that check.
const SR = { role: 'service_role' as const };

export async function requireOwnerUser(next = '/owner'): Promise<SessionUser> {
  const u = await currentUser();
  if (!u) redirect(`/sign-in?next=${encodeURIComponent(next)}`);
  return u;
}

/** The owner's home data, or null when the signed-in account is not an owner. */
export async function ownerHome(u: SessionUser): Promise<OwnerHome | null> {
  return homeOf(u.id);
}
// asked by the layout (R48: the home's gate above the loading boundary) and by the page in the same render: once per request
const homeOf = cache(async (id: string): Promise<OwnerHome | null> => {
  try {
    return (await rpc('owner_portal_home', { p_by: id }, SR)) as unknown as OwnerHome;
  } catch (e) {
    if (e instanceof DbError && /Not an owner account/.test(e.message)) return null;
    throw e;
  }
});

export async function requireOwner(next = '/owner'): Promise<{ user: SessionUser; home: OwnerHome }> {
  const user = await requireOwnerUser(next);
  const home = await ownerHome(user);
  if (!home) redirect('/owner/not-an-owner');
  return { user, home };
}

export async function ownerInvoice(u: SessionUser, number: string): Promise<OwnerInvoice> {
  if (!/^[A-Z]{2,4}-\d{1,10}$/i.test(number)) notFound();
  const i = (await rpc('owner_portal_invoice', { p_by: u.id, p_number: number }, SR)) as unknown as OwnerInvoice | null;
  if (!i) notFound();
  return i;
}

export async function ownerStatement(u: SessionUser, key: string): Promise<OwnerStatement> {
  let id = decodeURIComponent(key);
  // the statement emails link by number (/owner/statements/ST-1029): the owner's own list says which id it is
  if (!/^[0-9a-f-]{36}$/.test(id)) {
    if (!/^[A-Z]{1,4}-[0-9A-Z-]{1,24}$/.test(id)) notFound();
    const home = await ownerHome(u);
    const hit = home?.statements.find((x) => x.statement_number === id);
    if (!hit) notFound();
    id = hit.id;
  }
  const s = (await rpc('owner_portal_statement', { p_by: u.id, p_statement: id }, SR)) as unknown as OwnerStatement | null;
  if (!s) notFound();
  return s;
}

/** REQ-973 (6570): every fee of an approved statement, per car and booking. Null for an owner who is not a shareholder (regular owners
 *  keep the 1830 privacy rule; the database refuses them). */
export async function ownerFeeBreakdown(u: SessionUser, statementId: string): Promise<FeeBreakdown | null> {
  try {
    return (await rpc('owner_portal_fee_breakdown', { p_by: u.id, p_statement: statementId }, SR)) as unknown as FeeBreakdown;
  } catch (e) {
    if (e instanceof DbError && (e.code === '42501' || e.code === 'P0002')) return null;
    throw e;
  }
}

export async function ownerBookings(u: SessionUser, from?: string, to?: string): Promise<OwnerBooking[]> {
  return ((await rpc('owner_portal_bookings', { p_by: u.id, p_from: from, p_to: to }, SR)) ?? []) as unknown as OwnerBooking[];
}
/** The Rental history (2830): one page of every rental on the owner's cars that they may see, with the totals. */
export async function ownerRentalHistory(u: SessionUser, q: HistoryQuery, newest: boolean): Promise<RentalHistory | null> {
  return ((await rpc('owner_portal_rental_history', { p_by: u.id, p_car: q.car ?? undefined, p_newest: newest, p_offset: historyOffset(q), p_limit: HISTORY_PAGE }, SR)) ?? null) as unknown as RentalHistory | null;
}
export async function ownerDocuments(u: SessionUser): Promise<OwnerDoc[]> {
  return ((await rpc('owner_portal_documents', { p_by: u.id }, SR)) ?? []) as unknown as OwnerDoc[];
}
export async function ownerForms(u: SessionUser): Promise<OwnerForm[]> {
  return ((await rpc('owner_portal_forms', { p_by: u.id }, SR)) ?? []) as unknown as OwnerForm[];
}

export interface OwnerView { bookings: OwnerBooking[]; months: MonthStat[]; live: Record<string, Live>; photo: Record<string, Photo | null> }
/**
 * What the owner portal's design shows beside the home read (October 24, 2026): the owner's bookings, six months of their
 * own figures, each car's status right now and its cover photo from the public website (getFleet: listed cars only, the
 * same data any visitor sees). Read only.
 */
export async function ownerView(u: SessionUser, home: OwnerHome, opts: { months?: number } = {}): Promise<OwnerView> {
  const [bookings, fleet] = await Promise.all([ownerBookings(u).catch(() => [] as OwnerBooking[]), getFleet().catch(() => [])]);
  const now = new Date();
  const ids = new Set(home.vehicles.map((v) => v.vehicle_id));
  const photo: Record<string, Photo | null> = {};
  for (const c of fleet) if (ids.has(c.vehicle_id)) photo[c.vehicle_id] = c.cover;
  const live: Record<string, Live> = {};
  for (const v of home.vehicles) live[v.vehicle_id] = liveStatus(v, bookings, now);
  return { bookings, months: monthStats(home, bookings, undefined, opts.months ?? 6), live, photo };
}

/** The month to date (0151): what this month's statement would say today, built and rolled back in the database
 *  (provisional), or the approved statement when there is one (final). Null when it cannot be worked out now. */
/** REQ-1175: Admin's owner page shows the owner's own money view: the same reads as the owner's portal, for the owner's
 *  sign-in. Only for a page that already checked requireAdmin. */
export async function ownerMoneyFor(ownerUserId: string): Promise<{ home: OwnerHome | null; mtd: OwnerMonthToDate | null }> {
  const u = { id: ownerUserId } as SessionUser;
  const [home, mtd] = await Promise.all([homeOf(ownerUserId).catch(() => null), ownerMonthToDate(u)]);
  return { home, mtd };
}

export async function ownerMonthToDate(u: SessionUser, month?: string): Promise<OwnerMonthToDate | null> {
  try {
    return (await rpc('owner_portal_month_to_date', { p_by: u.id, ...(month && /^\d{4}-\d{2}-01$/.test(month) ? { p_month: month } : {}) }, SR)) as unknown as OwnerMonthToDate;
  } catch (e) {
    console.error('owner month to date', e instanceof Error ? e.message : e);
    return null;
  }
}

/** Earnings by car and month (REQ-974, 7530): the owner's own cars and bookings, redacted for a regular owner (1830). */
export async function ownerCarEarnings(u: SessionUser, month: string, car?: string | null): Promise<OwnerEarnings> {
  return (await rpc('owner_portal_car_earnings', { p_by: u.id, p_month: `${month}-01`, ...(car && /^[0-9a-f-]{36}$/i.test(car) ? { p_vehicle: car } : {}) }, SR)) as unknown as OwnerEarnings;
}
