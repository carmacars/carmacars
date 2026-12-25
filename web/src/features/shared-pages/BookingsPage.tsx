import { carScope } from '@/server/car-scope';
import { SortSelect } from '@/features/admin/SortTable';
import { listSort } from '@/server/list-sorts';
import { sortRows, sqlOrder } from '@/lib/sort';
import Link from '@/components/Link';
import type { DraftRow } from '@/server/actions/supply';
import { PageHead, Search } from '@/features/admin/ui';
import { BookingRows, type BookingRow } from '@/features/bookings-now/BookingRows';
import { BookingsNow } from '@/features/bookings-now/BookingsNow';
import { BookingsHead, BookingsTabs, tabsOf } from '@/features/bookings-now/BookingsTabs';
import { OutToday } from '@/features/bookings-now/OutToday';
import { OverduePayments } from '@/features/bookings-now/OverduePayments';
import { money } from '@/features/bookings-now/model';
import { lateLabel } from '@/features/handover/late';
import { ListFilters } from '@/features/list-filters/ListFilters';
import { UnfinishedRentals } from '@/features/supply/UnfinishedRentals';
import { seesUnfinished } from '@/features/supply/unfinished';
import { boardPics, bookingCards, bookingsCounts, bookingsNow, goingOutToday, overduePayments } from '@/server/bookings-now';
import { carPics } from '@/server/car-pics';
import { PhoneTop } from '@/features/phone/Work';
import { nowWords } from '@/features/bookings-now/phone-rows';
import { redirect } from 'next/navigation';
import type { PageCtx } from '@/features/shared-pages/context';

// r31 "Simple": one Bookings page for Admin and staff. Both open on Now (0330), live; an Admin also has All bookings by
// status (?view=all), staff find any booking with a logged search (0200) and see their own bookings with the commission
// (0332). The database decides what each function reads (Sales: no money, no renters' phones and emails).
export async function BookingsPage({ ctx, sp }: { ctx: PageCtx; sp: Record<string, string | undefined> }) {
  // called, not rendered as elements, so a redirect answers as one (not inside a streamed page)
  return ctx.viewer.role === 'admin' ? AdminBookings({ ctx, sp }) : FindBooking({ ctx, sp });
}

// Out now (0330): on rent, and confirmed with the pickup time passed and no check-in recorded, in one list (the owner:
// "some of the confirmed ones are on rent"). An old ?status=on_rent link opens it.
// r32: five chips, the ones that need action first; Closed and Cancelled are found with the search (or ?status=, kept)
const STATUSES: Array<[string, string]> = [['', 'All'], ['out', 'Out now'], ['confirmed', 'Booked'], ['returned', 'Returned'], ['cancelled', 'Cancelled']];
// requests, offers and bookings waiting for payment live under Requests and offers; an old ?status= for them still lists them here
type Row = { id: string; booking_number: string; status: string; awaiting_signature?: boolean; vehicle_name: string; renter_name: string; pickup_at: string; return_at: string; total_due_at_booking_cents: number; bill_to: string; blocks_calendar: boolean; checked_in_at?: string | null; minutes_late?: number | null };

// Bookings (Release 26, migration 0330). Now, the default: which cars are out and with whom, when each is due back and
// pays next, what goes out in the next 72 hours and whether it is ready, the money due and the free cars, live. All
// bookings (?view=all): the search and the list by status, as before. A link from before (?status=, ?q=, ?supply=,
// ?added=) opens All bookings with its filter.
async function AdminBookings({ ctx, sp }: { ctx: PageCtx; sp: Record<string, string | undefined> }) {
  const { list, user, ops } = ctx;
  if (sp.view === 'today' || sp.view === 'overdue') return DayView({ ctx, view: sp.view });
  if (sp.view !== 'all') {
    if (sp.status || sp.q || sp.supply || sp.added) {
      const q = new URLSearchParams(Object.entries(sp).filter(([, v]) => typeof v === 'string' && v) as Array<[string, string]>);
      q.set('view', 'all');
      redirect(`/admin/bookings?${q.toString()}`);
    }
    const [board, counts, drafts] = await Promise.all([bookingsNow(user.id).catch(() => null), bookingsCounts(user.id, tabsOf(null)),
      ops<DraftRow[]>('drafts', { kind: 'rental' }).catch(() => [] as DraftRow[])]);
    // the clock the page is drawn at: the browser starts from it, so its first render matches this one
    const at = new Date().getTime();
    const pics = await boardPics(board);
    return (
      <>
        <BookingsHead current="now" lead="What is out, coming back, going out and owed, live. Toronto time." counts={counts} phone={{ lead: nowWords(board) }} />
        <UnfinishedRentals rows={drafts} base="/admin" />
        <BookingsNow initial={board} at={at} src="/api/staff/bookings-now" base="/admin" pics={pics} />
      </>
    );
  }
  if (sp.status === 'on_rent') redirect(`/admin/bookings?${new URLSearchParams({ ...Object.fromEntries(Object.entries(sp).filter(([, v]) => typeof v === 'string') as Array<[string, string]>), status: 'out' }).toString()}`);
  const status = sp.status ?? '';
  // Out now: the ids the board lists as out
  const outIds = status === 'out' ? ((await bookingsNow(user.id).catch(() => null))?.out ?? []).map((r) => r.booking_id) : null;
  // 0200: the search finds a booking by its number, the renter's or a driver's name, email, phone, plate or car code
  const q = (sp.q ?? '').trim();
  const found = q ? (await ops<Array<{ id: string }>>('bookings_search', { q, status: status === 'out' ? '' : status, limit: 200 })).map((b) => b.id) : null;
  // Bill to: the renter, or an insurer (in full or split)
  const billEq: Record<string, unknown> = sp.bill === 'renter' ? { bill_to: 'renter' } : sp.bill === 'insurer' ? { bill_to: ['insurer', 'split'] } : {};
  // REQ-1356: the car filter, in SQL, so it looks through every booking and not only the newest 200
  Object.assign(billEq, await carScope(user.id, sp));
  const byQ = (eq: Record<string, unknown>) => ({ ...billEq, ...(found ? { ...eq, id: found.length ? found : ['00000000-0000-0000-0000-000000000000'] } : eq) });
  // r43: Newest first (by when the booking was made) unless the person chose otherwise (REQ-1336); ordered in SQL
  const sort = await listSort(sp.sort, 'bookings', ['newest', 'oldest']);
  const by = sqlOrder(sort, { created: 'created_at' });
  const NONE = '00000000-0000-0000-0000-000000000000';
  const res = outIds // Out now is a schedule: the car due back first
    ? await list<Row>('bookings', { eq: { ...billEq, id: (found ? outIds.filter((x) => found.includes(x)) : outIds).concat(NONE) }, order: 'return_at', asc: true, limit: 200 })
    : await list<Row>('bookings', { eq: byQ(status ? { status } : {}), order: by.order, asc: by.asc, limit: 200 });
  // by who supplies the car, or only the rentals added by hand (0046)
  const keep = sp.supply || sp.added ? new Set((await ops<Array<{ id: string }>>('bookings_by_supply', { supply: sp.supply ?? '', added: !!sp.added, status: status === 'out' ? '' : status, limit: 2000 })).map((b) => b.id)) : null;
  const rows = keep ? res.rows.filter((r) => keep.has(r.id)) : res.rows;
  const drafts = await ops<DraftRow[]>('drafts', { kind: 'rental' }).catch(() => [] as DraftRow[]);
  // bookings waiting for payment (the renter accepted, has not paid): in All they are never cut by the limit, each in its place by date
  const waiting = status ? null : await list<Row>('bookings', { eq: byQ({ status: 'pending_payment' }), order: by.order, asc: by.asc, limit: 200 });
  const waitingRows = waiting ? (keep ? waiting.rows.filter((r) => keep.has(r.id)) : waiting.rows) : [];
  const ids = new Set(waitingRows.map((r) => r.id));
  const listed = waitingRows.length ? sortRows([...waitingRows, ...rows.filter((r) => !ids.has(r.id))], sort, { created: 'created_at', active: null, name: null }) : rows;
  const count = keep ? listed.length : res.count;
  const cards = await bookingCards(user.id, listed.map((r) => r.id));
  const pics = await carPics(Object.values(cards).map((c) => c.car), 'id');
  const sortable = !outIds && listed.length > 1;
  const oldest = sort === 'oldest';
  const flip = new URLSearchParams([...Object.entries(sp).filter(([k, v]) => k !== 'sort' && typeof v === 'string' && v) as Array<[string, string]>, ['view', 'all'], ['sort', oldest ? 'newest' : 'oldest']].filter(([k], i, a) => a.findIndex(([x]) => x === k) === i) as Array<[string, string]>);
  const at = new Date().getTime();
  return (
    <>
      <BookingsHead current="all" lead={`${count} found. Open one for its trip, payments and documents.`} counts={await bookingsCounts(user.id, tabsOf(null))}
        phone={{ lead: `${count} ${count === 1 ? 'booking' : 'bookings'}`, menu: sortable ? [{ label: oldest ? 'Newest first' : 'Oldest first', href: `/admin/bookings?${flip.toString()}`, icon: 'swap' }] : [] }} />
      <ListFilters id="admin-bookings" base="/admin/bookings?view=all" sp={sp} search={{ placeholder: 'Booking number, name, email, phone, plate, car code or insurer', action: '/admin/bookings' }}
        chips={{ name: 'status', label: 'Status', options: STATUSES }} kept={['bill', 'supply', 'added']} />
      {sortable && <PhoneTop><div className="adm-sortbar"><SortSelect list="bookings" options={['newest', 'oldest']} def="newest" /></div></PhoneTop>}
      <UnfinishedRentals rows={drafts} base="/admin" />
      {waitingRows.length > 0 && <PhoneTop day={`${waitingRows.length} booked with the payment due`}><p className="small" data-testid="bookings-waiting-payment">{waitingRows.length === 1 ? '1 booking is' : `${waitingRows.length} bookings are`} booked with the payment due: the renter accepted the offer and has not paid yet.</p></PhoneTop>}
      <BookingRows rows={listed.map((r) => ({ ...r, late: lateLabel(r) }))} cards={cards} pics={pics} base="/admin" at={at} empty={q ? `Nothing matches "${q}".` : 'No bookings with these filters.'} />
    </>
  );
}

// REQ-1361, REQ-1362: Going out today (every car leaving today, booked or still on an offer) and Overdue payments, each its
// own tab, for an Admin and for the staff functions tabsOf names. The database decides who reads each.
async function DayView({ ctx, view }: { ctx: PageCtx; view: 'today' | 'overdue' }) {
  const { user, aal } = ctx;
  const fn = ctx.viewer.role === 'staff' ? ctx.viewer.fn : null;
  const base = fn ? '/staff' : '/admin';
  const opts = { va: fn, aal };
  const tabs = tabsOf(fn);
  const [today, overdue, counts] = await Promise.all([view === 'today' ? goingOutToday(user.id, opts).catch(() => null) : null,
    view === 'overdue' ? overduePayments(user.id, opts) : null, bookingsCounts(user.id, tabs, opts)]);
  const at = new Date().getTime();
  return (<>
    {fn ? <><PageHead title="Bookings" /><BookingsTabs current={view} counts={counts} fn={fn} /></> : <BookingsHead current={view} counts={counts} />}
    {overdue ? <OverduePayments rows={overdue} base={base} now={at} />
      : <OutToday initial={today} at={at} src={`/api/staff/bookings-now?view=today${fn ? `&va=${fn}` : ''}`} base={fn === 'sales' ? null : base} jobs={fn === null ? '/admin/field-jobs' : fn === 'fleet' ? '/staff/fleet' : null} />}
  </>);
}

type StaffRow = { id: string; booking_number: string; status: string; vehicle_name: string; car_code: string | null; plate: string | null; renter_name: string | null; pickup_at: string; return_at: string; matched: string };
type MyRow = BookingRow & { how: 'credited' | 'added' | 'offer'; commission: { status: string; amount_cents: number } | null };
const COMMISSION: Record<string, [string, 'red' | 'dark' | 'amber' | 'ok' | 'quiet']> = { accruing: ['counting this month', 'amber'], pending_approval: ['waiting for approval', 'amber'], approved: ['approved', 'ok'], paid: ['paid', 'ok'], reversed: ['reversed', 'quiet'], void: ['none', 'quiet'] };
function commissionTag(r: MyRow): Array<[string, 'red' | 'dark' | 'amber' | 'ok' | 'quiet']> {
  if (!r.commission) return [[r.how === 'credited' ? 'Commission: not earned yet' : r.how === 'added' ? 'Added by you' : 'Offered by you', 'quiet']];
  const [w, t] = COMMISSION[r.commission.status] ?? [r.commission.status, 'quiet' as const];
  return [[`Commission ${r.commission.amount_cents ? `${money(r.commission.amount_cents)} ` : ''}${w}`, t]];
}
const MATCHED: Record<string, string> = { number: 'Booking number', renter: 'Renter', driver: 'Driver', email: 'Email', phone: 'Phone', plate: 'Plate', car_code: 'Car code' };

// Find a booking (0200): by its number (CC-1042, cc1042 or 1042), the renter's or a driver's name, an email, a phone
// number, a plate or a car code. Every search is logged, as Find a renter.
async function FindBooking({ ctx, sp }: { ctx: PageCtx; sp: Record<string, string | undefined> }) {
  const { user, aal, ops } = ctx;
  const fn = ctx.viewer.role === 'staff' ? ctx.viewer.fn : null;
  if (sp.view === 'today' || (sp.view === 'overdue' && tabsOf(fn).includes('overdue'))) return DayView({ ctx, view: sp.view });
  const q = (sp.q ?? '').trim();
  const rows = q.length >= 3 ? await ops<StaffRow[]>('bookings_search', { q, limit: 50 }, true).catch(() => [] as StaffRow[]) : [];
  // Release 26 (0330): the office opens on Now (read-only; the database checks the function). r27 consolidation (0500):
  // every office role, as Admin: finance with the money, Sales without the money and without renters' phones and emails
  const board = !q ? await bookingsNow(user.id, { va: fn, aal }).catch(() => null) : null;
  // Release 26 (0332): every office function sees the bookings they are credited with, sent the offer for or added (Sales:
  // "unable to see his bookings"), with the commission on each
  const mine = !q ? await ops<MyRow[]>('my_bookings', {}, true).catch(() => [] as MyRow[]) : [];
  // r48 ops: Sales chase a sale to its end: the rentals started and not finished, on their Bookings
  const drafts = !q && seesUnfinished({ role: 'staff', fn }) ? await ops<DraftRow[]>('drafts', { kind: 'rental' }).catch(() => [] as DraftRow[]) : [];
  const at = new Date().getTime();
  const nowPics = await boardPics(board);
  const ids = [...rows.map((r) => r.id), ...mine.map((r) => r.id)];
  const cards = ids.length ? await bookingCards(user.id, ids, { va: fn, aal }) : {};
  const pics = await carPics(Object.values(cards).map((c) => c.car), 'id');
  return (<>
    <PageHead title={board ? 'Bookings now' : 'Bookings'} purpose={board ? 'What is out, coming back, going out and owed, live. Toronto time. Search finds any booking; every search is logged.' : 'Search by booking number, renter or driver name, email, phone, plate or car code. Every search is logged.'}>
      <Search action="/staff/bookings" value={q} placeholder="CC-1042, name, email, phone, plate or car code" />
      <Link prefetch={false} className="btn btn--primary btn--sm" href="/staff/bookings/new" data-testid="add-rental-link">Add a rental</Link></PageHead>
    {board && <BookingsTabs current="now" fn={fn} counts={await bookingsCounts(user.id, tabsOf(fn), { va: fn, aal })} />}
    <UnfinishedRentals rows={drafts} base="/staff" />
    {board && <BookingsNow initial={board} at={at} src={`/api/staff/bookings-now?va=${fn}`} base={fn === 'sales' ? null : '/staff'} pics={nowPics} />}
    {!q && (mine.length > 0 || !board) && (
      <section className="bn-sec" aria-labelledby="my-bk-h" data-testid="my-bookings">
        <header className="bn-sec__head"><h2 id="my-bk-h">My bookings <span className="bn-count">{mine.length}</span></h2><p className="bn-sec__note">Credited to you, offered by you or added by you, with your commission</p></header>
        <BookingRows list="my-bookings" rows={mine.map((r) => ({ ...r, tags: commissionTag(r) }))} cards={cards} pics={pics} base="/staff" at={at} testId="my-bookings-list" empty="No bookings of yours yet. Offers you send and rentals you add show up here." />
      </section>)}
    {!q && !board && <p className="adm-empty" data-testid="booking-search-hint">Search any booking: type at least 3 characters, then press Enter.</p>}
    {q && q.length < 3 && <p className="small muted">Type at least 3 characters.</p>}
    {q.length >= 3 && <BookingRows rows={rows.map((r) => ({ ...r, found: MATCHED[r.matched] ?? r.matched }))} cards={cards} pics={pics} base="/staff" at={at} testId="booking-search" empty={`Nothing matches "${q}".`} />}
  </>);
}
