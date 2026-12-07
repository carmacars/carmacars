// Which parts of the app a person has. One app for every role: the tabs follow what the account holds. No imports
// besides the shared types.
import type { Roles } from '../shared.ts';

export type Tab = 'home' | 'explore' | 'trips' | 'field' | 'inbox' | 'leads' | 'owner' | 'more' | 'profile';
export const TAB_LABEL: Record<Tab, string> = { home: 'Home', explore: 'Cars', trips: 'Trips', field: 'Today', inbox: 'Inbox', leads: 'Leads', owner: 'My cars', more: 'More', profile: 'Account' };
/** At most five tabs, as on every phone app; the rest sits in More or Account. */
const MAX_TABS = 5;

export function holdsSales(r: Roles): boolean {
  const fns = r.va_functions ?? [];
  return r.admin || r.va === 'sales' || r.va === 'cs' || fns.includes('sales') || fns.includes('cs');
}
/** The tabs, in order. Signed out: the cars and the profile (where sign-in is). Staff who are held (onboarding, the
 *  academy, the agreement, or locked) get no work tabs: the site finishes those steps. */
export function tabsFor(r: Roles | null, portal?: string | null): Tab[] {
  if (!r) return ['home', 'explore', 'more', 'profile'];
  // REQ-844: the portal picked on Choose a portal (app/auth/choose-portal.tsx): only that portal's tabs
  if (portal) r = onlyPortal(r, portal);
  const held = !!(r.onboarding_locked || r.academy_locked || r.agreement_locked || r.inactive_locked);
  const t: Tab[] = [];
  if (r.field && !held) t.push('field');
  if ((r.va || r.field || r.admin) && !held) t.push('inbox');
  if (holdsSales(r) && !held) t.push('leads');
  if (r.owner) t.push('owner');
  // REQ-842: renters open on the website's home page; staff and owners open on their work
  if (!t.length) t.push('home');
  t.push('explore');
  if (r.renter || (!r.staff && !r.owner && !r.admin)) t.push('trips');
  if (t.length < MAX_TABS - 1) t.push('more');
  return [...t.slice(0, MAX_TABS - 1), 'profile'];
}
/** The account's roles narrowed to one portal (the keys of the site's portal list: admin, va, investor, owner, account). */
export function onlyPortal(r: Roles, portal: string): Roles {
  const none: Roles = { ...r, admin: false, va: null, va_functions: [], field: false, owner: false, renter: false, investor: false, staff: false };
  if (portal === 'admin' && r.admin) return { ...none, admin: true };
  if (portal === 'va' && (r.va || r.field)) return { ...none, va: r.va, va_functions: r.va_functions, field: r.field, staff: r.staff };
  if (portal === 'owner' && r.owner) return { ...none, owner: true };
  if (portal === 'investor' && r.investor) return { ...none, investor: true };
  if (portal === 'account' && r.renter) return { ...none, renter: true };
  return r;
}
/** Where the app opens for this person. */
export const homeTab = (r: Roles | null): Tab => tabsFor(r)[0]!;
/** The site's portal for the long tail (the Admin portal, the investor portal, staff pages the app does not have). */
export function portalPath(r: Roles | null): string | null {
  if (!r) return null;
  if (r.admin) return '/admin';
  if (r.staff || r.va) return '/staff';
  if (r.investor) return '/investor';
  return null;
}
export const heldMessage = (r: Roles | null): string | null =>
  !r ? null : r.inactive_locked ? 'Your staff access is locked after a while without signing in. Ask an Admin to unlock it.'
    : r.onboarding_locked || r.academy_locked || r.agreement_locked ? 'Finish your onboarding on carmacars.ca (the academy, your agreement and the team groups). Your work opens here when it is done.' : null;
