import './bookings-now.css';
import Link from '@/components/Link';
import { PhoneTop, type WorkLink } from '@/features/phone/Work';
import type { StaffFn } from '@/features/shared-pages/viewer';

// Bookings' tabs, one job each (the owner, Release 26: "We need less pages not more"): Now (what is out, coming back, going
// out, owed and free), Going out today (REQ-1361), Unfinished check-outs and Overdue payments (REQ-1362) and, for an Admin,
// All bookings (the search and the list by status). Staff get the tabs their role may read; the database checks each read.
export type BookingsTab = 'now' | 'today' | 'returns' | 'overdue' | 'all';
const TEXT: Record<BookingsTab, string> = { now: 'Now', today: 'Going out today', returns: 'Unfinished check-outs', overdue: 'Overdue payments', all: 'All bookings' };
const STAFF_TABS: Partial<Record<string, BookingsTab[]>> = { fleet: ['now', 'today', 'returns'], finance: ['now', 'today', 'returns', 'overdue'], cs: ['now', 'today', 'overdue'], sales: ['now', 'today'] };

/** The tabs a person has: an Admin (no function) all of them, staff those of their function. */
export const tabsOf = (fn: StaffFn | null): BookingsTab[] => (fn === null ? ['now', 'today', 'returns', 'overdue', 'all'] : STAFF_TABS[fn] ?? ['now']);
export const tabHref = (tab: BookingsTab, base: '/admin' | '/staff'): string =>
  tab === 'returns' ? (base === '/admin' ? '/admin/bookings/past-trips' : '/staff/past-trips') : `${base}/bookings${tab === 'now' ? '' : `?view=${tab}`}`;

export function BookingsTabs({ current, counts = {}, fn = null }: { current: BookingsTab; counts?: Partial<Record<BookingsTab, number>>; fn?: StaffFn | null }) {
  return (
    <nav className="bk-tabs" aria-label="Bookings" data-testid="bookings-tabs">
      {tabsOf(fn).map((k) => (
        <Link key={k} prefetch={false} href={tabHref(k, fn === null ? '/admin' : '/staff')} aria-current={k === current ? 'page' : undefined} data-testid={`bookings-tab-${k}`}>
          {TEXT[k]}{counts[k] ? <span className={`bk-tabs__n${k === 'today' ? ' is-quiet' : ''}`}>{counts[k]}</span> : null}
        </Link>))}
    </nav>
  );
}

/** The head of an Admin's Bookings pages: the title, the two ways to add one, then the tabs. `phone`: the app's one line in
 *  its place, with more places behind its "more" button. */
export function BookingsHead({ current, lead, counts, phone, children }: { current: BookingsTab; lead?: string; phone?: { lead: string; menu?: WorkLink[] }; counts?: Partial<Record<BookingsTab, number>>; children?: React.ReactNode }) {
  return (
    <header className="bk-head">
      <PhoneTop lead={phone?.lead ?? lead} menu={[{ label: 'Add a rental', href: '/admin/bookings/new', icon: 'plus', testId: 'add-rental-link' }, { label: 'Send an offer', href: '/admin/offers/new', icon: 'mail', testId: 'send-offer-link' }, ...(phone?.menu ?? [])]}>
      <div className="bk-head__top">
        <div><h1 className="bk-head__title">Bookings</h1>{lead && <p className="bk-head__lead">{lead}</p>}</div>
        <div className="bk-head__acts">
          {children}
          <Link prefetch={false} className="btn btn--ghost btn--sm" href="/admin/offers/new" data-testid="send-offer-link">Send an offer</Link>
          <Link prefetch={false} className="btn btn--primary btn--sm" href="/admin/bookings/new" data-testid="add-rental-link">Add a rental</Link>
        </div>
      </div>
      </PhoneTop>
      <BookingsTabs current={current} counts={counts} />
    </header>
  );
}
