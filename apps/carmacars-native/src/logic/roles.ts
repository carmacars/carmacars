// Which parts of the app a person has. One app for every role: the tabs follow what the account holds. No imports
// besides the shared types.
import type { Roles } from '../shared.ts';

export type Tab = 'home' | 'explore' | 'trips' | 'field' | 'inbox' | 'leads' | 'owner' | 'investor' | 'more' | 'profile' | 'todo' | 'bookings' | 'fleet';
export const TAB_LABEL: Record<Tab, string> = { home: 'Home', explore: 'Cars', trips: 'Trips', field: 'Today', inbox: 'Inbox', leads: 'Leads', owner: 'My cars', investor: 'Investments', more: 'More', profile: 'Account',
  todo: 'To do', bookings: 'Bookings', fleet: 'Cars' };
/** At most five tabs, as on every phone app; the rest sits in More or Account. */
const MAX_TABS = 5;

export function holdsSales(r: Roles): boolean {
  const fns = r.va_functions ?? [];
  return r.admin || r.va === 'sales' || r.va === 'cs' || fns.includes('sales') || fns.includes('cs');
}
/** The tabs, in order. Signed out: the cars and the profile (where sign-in is). Staff who are held (onboarding, the
 *  academy, the agreement, or locked) get no work tabs: the site finishes those steps. */
export function tabsFor(r: Roles | null): Tab[] {
  if (!r) return ['home', 'explore', 'more', 'profile'];
  const held = !!(r.onboarding_locked || r.academy_locked || r.agreement_locked || r.inactive_locked);
  // REQ-842 slice 2: an Admin works the whole business from the app, as from /admin: To do, Bookings, Cars, Inbox and
  // More (every other Admin page, the public pages and Account)
  if (r.admin && !held) return ['todo', 'bookings', 'fleet', 'inbox', 'more'];
  const t: Tab[] = [];
  if (r.field && !held) t.push('field');
  if ((r.va || r.field || r.admin) && !held) t.push('inbox');
  if (holdsSales(r) && !held) t.push('leads');
  if (r.owner) t.push('owner');
  // REQ-844: the investor portal is native (app/(tabs)/investor.tsx and app/investor)
  if (r.investor) t.push('investor');
  // REQ-844: renters open on the website's home page; staff and owners open on their work
  if (!t.length) t.push('home');
  t.push('explore');
  if (r.renter || (!r.staff && !r.owner && !r.admin && !r.investor)) t.push('trips');
  if (t.length < MAX_TABS - 1) t.push('more');
  return [...t.slice(0, MAX_TABS - 1), 'profile'];
}
/** Where the app opens for this person. */
export const homeTab = (r: Roles | null): Tab => tabsFor(r)[0]!;
/** The site's portal for the long tail (the Admin portal, staff pages the app does not have). The investor portal is in the app. */
export function portalPath(r: Roles | null): string | null {
  if (!r) return null;
  if (r.admin) return '/admin';
  if (r.staff || r.va) return '/staff';
  return null;
}
export const heldMessage = (r: Roles | null): string | null =>
  !r ? null : r.inactive_locked ? 'Your staff access is locked after a while without signing in. Ask an Admin to unlock it.'
    : r.onboarding_locked || r.academy_locked || r.agreement_locked ? 'Finish your onboarding on carmacars.ca (the academy, your agreement and the team groups). Your work opens here when it is done.' : null;
