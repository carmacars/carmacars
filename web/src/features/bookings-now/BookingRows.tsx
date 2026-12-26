import Link from '@/components/Link';
import { CarBar, CarItems, SortBar, SortedItems } from '@/components/portal-ui/SortedList';
import type { ListId } from '@/lib/lists';
import { OWNER_TRIP } from '@/features/request-history/model';
import { CarLine, Chip, Who } from './parts';
import { BILL_WORDS, day, money, when, type Car } from './model';
import type { Card, Cards } from './cards';
import { PhoneWork } from '@/features/phone/Work';
import { carRefs } from '@/features/car-picker/model';
import type { CarPic, PhonePill } from '@/features/phone/Phone';
import { PILL } from './phone-rows';

// All bookings (Release 26 part 2, migration 0332), for an Admin and for staff alike: one clean row per booking in place
// of the table. The status in plain words, the car with its photo, the renter with Call and Text, the dates, the money
// (paid up, due, overdue, insurer billed) and Bill to; the booking number opens it. Cards on a phone, rows from 64rem.
export interface BookingRow {
  id: string; booking_number: string; status: string; vehicle_name: string; renter_name: string | null; pickup_at: string; return_at: string;
  total_due_at_booking_cents?: number | null; bill_to?: string | null; blocks_calendar?: boolean | null; awaiting_signature?: boolean; late?: string | null; checked_in_at?: string | null;
  /** a search: what matched (Booking number, Renter, Plate...) */ found?: string | null;
  /** more chips after the status (My bookings: the commission) */ tags?: Array<[string, 'red' | 'dark' | 'amber' | 'ok' | 'quiet']>;
}

const STATUS: Record<string, [string, 'red' | 'dark' | 'amber' | 'ok' | 'quiet']> = {
  requested: ['Request', 'amber'], offered: ['Offer out', 'amber'], pending_payment: ['Accepted · payment due', 'dark'], tentative: ['Tentative', 'amber'],
  confirmed: ['Booked', 'dark'], on_rent: ['Out', 'red'], returned: ['Returned', 'ok'], closed: ['Closed', 'quiet'],
  cancelled: ['Cancelled', 'quiet'], declined: ['Declined', 'quiet'], expired: ['Expired', 'quiet'], no_show: ['No show', 'quiet']
};

function moneyWords(c: Card | undefined, total: number | null | undefined): { text: string; tone: 'red' | 'dark' | 'amber' | 'ok' | 'quiet' } {
  const m = c?.money;
  if (!m) return { text: total ? money(total) : '', tone: 'quiet' };
  if (m.state === 'none') return { text: 'Insurer billed', tone: 'quiet' };
  if (m.state === 'paid') return { text: 'Paid up', tone: 'ok' };
  if (m.state === 'overdue') return { text: `${money(m.next_cents ?? m.open_cents)} overdue`, tone: 'red' };
  return { text: `${money(m.open_cents)} to pay`, tone: m.state === 'soon' ? 'dark' : 'amber' };
}

export function BookingRows({ rows, cards, pics = {}, base, at, empty, testId = 'bookings', list }: { /** REQ-1336: a Sort control and the remembered choice; without it the rows stay in the page's order */ list?: ListId; rows: BookingRow[]; cards: Cards; /** the app's pictures of the cars, by car */ pics?: Record<string, CarPic>; base: string; at: number; empty: string; testId?: string }) {
  if (!rows.length) return <PhoneWork rows={[]} empty={{ icon: 'car', title: empty }} testId={`${testId}-empty`}><p className="bn-none" data-testid={`${testId}-empty`}>{empty}</p></PhoneWork>;
  const phone = rows.map((r) => {
    const c = cards[r.id];
    const [word, tone] = r.awaiting_signature ? ['Waiting for signature', 'amber' as const] : STATUS[r.status] ?? [r.status.replace(/_/g, ' '), 'quiet' as const];
    const mw = moneyWords(c, r.total_due_at_booking_cents);
    const bill = c?.bill_to ?? r.bill_to ?? 'renter';
    const over = ['closed', 'cancelled', 'declined', 'expired', 'no_show'].includes(r.status);
    const pills: PhonePill[] = [{ label: word, tone: r.status === 'on_rent' ? 'ink' : PILL[tone] }, ...(r.late ? [{ label: r.late, tone: 'red' as const }] : []), ...(mw.text && !over ? [{ label: mw.text, tone: PILL[mw.tone] }] : []),
      ...(bill !== 'renter' && mw.text !== 'Insurer billed' ? [{ label: BILL_WORDS[bill] ?? bill }] : []), ...(c?.owner_trip ? [{ label: OWNER_TRIP, tone: 'warn' as const }] : []), ...(c?.placeholder ? [{ label: 'Placeholder' }] : r.blocks_calendar === false ? [{ label: 'Not blocking' }] : []),
      ...(r.tags ?? []).map(([label, k]) => ({ label, tone: PILL[k] })), ...(r.found ? [{ label: `Found by ${r.found}` }] : [])];
    return { id: r.id, href: `${base}/bookings/${encodeURIComponent(r.booking_number)}`, title: c?.car.name ?? r.vehicle_name, sub: `${r.renter_name ?? 'No renter'} \u00b7 ${r.booking_number}`, note: `${day(r.pickup_at)} to ${day(r.return_at)}`,
      pic: (c && pics[c.car.id]) || null, pills, testId: `bk-${r.booking_number}` };
  });
  const row = (r: BookingRow) => {
    const c = cards[r.id];
    const car: Car = c?.car ?? { id: r.id, name: r.vehicle_name, code: null, plate: null, photo: null };
    const href = `${base}/bookings/${encodeURIComponent(r.booking_number)}`;
    const [word, tone] = r.awaiting_signature ? ['Waiting for signature', 'amber' as const] : STATUS[r.status] ?? [r.status.replace(/_/g, ' '), 'quiet' as const];
    const mw = moneyWords(c, r.total_due_at_booking_cents);
    const bill = c?.bill_to ?? r.bill_to ?? 'renter';
    return (
      <article key={r.id} className={`bk-row${r.late ? ' is-late' : ''}`} role="listitem" data-testid={`bk-${r.booking_number}`}>
        <div className="bk-row__st">
          <Link prefetch={false} className="bk-row__no" href={href}>{r.booking_number}</Link>
          <span className="bk-row__chips"><Chip tone={tone}>{word}</Chip>{c?.owner_trip && <Chip tone="amber" testId={`bk-owner-${r.booking_number}`}>{OWNER_TRIP}</Chip>}{c?.placeholder && <Chip>Placeholder</Chip>}{r.blocks_calendar === false && !c?.placeholder && <Chip>Not blocking</Chip>}{r.tags?.map(([t, k]) => <Chip key={t} tone={k}>{t}</Chip>)}</span>
          {r.late && <span className="bk-row__late" data-testid="list-late">{r.late}</span>}
          {r.found && <span className="bn-sub">Found by {r.found}</span>}
        </div>
        <div className="bk-row__car"><CarLine car={car} number="" href={null} /></div>
        <div className="bk-row__who">{r.renter_name ? <Who r={{ id: r.id, name: r.renter_name, phone: c?.phone ?? null }} booking={r.booking_number} /> : <span className="bn-sub">No renter</span>}</div>
        <div className="bk-row__dates"><span className="bn-k">Dates</span><span>{when(r.pickup_at, at)}</span><span className="bn-sub">to {when(r.return_at, at)}</span></div>
        <div className="bk-row__money"><span className="bn-k">Money</span><Chip tone={mw.tone}>{mw.text}</Chip></div>
        <div className="bk-row__bill"><span className="bn-k">Bill to</span><span>{BILL_WORDS[bill] ?? bill}</span></div>
      </article>
    );
  };
  return (
    <PhoneWork rows={phone} cars={carRefs(rows)} testId={testId}>
    {list ? <SortBar list={list} rows={rows} /> : <CarBar rows={rows} />}
    <div className="bk-rows" role="list" data-testid={testId}>
      <div className="bk-rows__head" aria-hidden="true"><span>Booking</span><span>Car</span><span>Renter</span><span>Dates</span><span>Money</span><span>Bill to</span></div>
      {list ? <SortedItems list={list} rows={rows}>{row}</SortedItems> : <CarItems rows={rows}>{row}</CarItems>}
    </div>
    </PhoneWork>
  );
}
