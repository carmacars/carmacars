// Which parts of the app a person has. One app for every role: the tabs follow what the account holds. No imports
// besides the shared types.
import type { Roles } from '../shared.ts';
import { staffTop, type TopLink } from '../shared.ts';

export type Tab = 'home' | 'explore' | 'trips' | 'field' | 'inbox' | 'leads' | 'owner' | 'investor' | 'imodel' | 'idocs' | 'iupdates' | 'more' | 'profile' | 'todo' | 'bookings' | 'fleet' | 'w1' | 'w2' | 'w3' | 'w4';
/** The staff tabs w1 to w4: the staff portal's top bar buttons, in order (their labels come from staffTabs). */
export const WORK_TABS = ['w1', 'w2', 'w3', 'w4'] as const;
export const TAB_LABEL: Record<Tab, string> = { home: 'Home', explore: 'Cars', trips: 'Trips', field: 'Today', inbox: 'Messages', leads: 'Leads', owner: 'My cars', investor: 'Home', imodel: 'Live sheets', idocs: 'Documents', iupdates: 'Updates', more: 'More', profile: 'Account',
  todo: 'To do', bookings: 'Bookings', fleet: 'Cars', w1: 'To do', w2: 'Work', w3: 'Work', w4: 'Work' };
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
  // REQ-842 slice 2: an Admin works the whole business from the app, as from /admin: To do, Bookings, Cars, Inbox and
  // More (every other Admin page, the public pages and Account)
  if (r.admin && !held) return ['todo', 'bookings', 'fleet', 'inbox', 'more'];
  // REQ-844 slice 3: staff work from the app as from /staff: the top bar's buttons of their function (To do, Requests,
  // Money...) as tabs, then More (the staff menu, the public pages and Account). Held staff open on their portal home,
  // which takes them to what is left (the welcome steps, the academy, the agreement).
  if ((r.va || r.field) && !r.admin) {
    const links = staffTabs(r);
    return [...WORK_TABS.slice(0, Math.max(1, links.length)), 'more'];
  }
  // REQ-1131 (Abbas Dec 13: "show things that aren't necessarily relevant and don't show things that should be there"):
  // an investor's tabs are the investor portal's menu (INVESTOR_NAV), never the public car search. Someone who holds two
  // portals picks one on Choose a portal (onlyPortal above). The owner and renter tabs are the app thread's (1dwcnq).
  if (r.investor && !r.owner && !r.va && !r.field) return ['investor', 'imodel', 'idocs', 'iupdates', 'profile'];
  const t: Tab[] = [];
  if (r.field && !held) t.push('field');
  if ((r.va || r.field || r.admin) && !held) t.push('inbox');
  if (holdsSales(r) && !held) t.push('leads');
  if (r.owner) t.push('owner');
  // REQ-844: the investor portal is native (app/(tabs)/investor.tsx and app/investor)
  if (r.investor) t.push('investor');
  // REQ-844: renters open on the website's home page (its menu holds the site's pages); staff and owners open on their
  // work. REQ-984 (Mahad doc 2 edit 36): then the renter's short menu: Search cars, My bookings, Messages, and Account
  if (!t.length) t.push('home');
  t.push('explore');
  if (r.renter || (!r.staff && !r.owner && !r.admin && !r.investor)) t.push('trips');
  // REQ-982, REQ-984: Messages for the owner and the renter too (the renter's short menu: Search cars, My bookings, Messages)
  if (!t.includes('inbox') && (r.owner || r.renter)) t.push('inbox');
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
/** The site's portal for the long tail (the Admin portal, staff pages the app does not have). The investor portal is in the app. */
export function portalPath(r: Roles | null): string | null {
  if (!r) return null;
  if (r.admin) return '/admin';
  if (r.staff || r.va) return '/staff';
  return null;
}
export const heldMessage = (r: Roles | null): string | null =>
  !r ? null : r.inactive_locked ? 'Your staff access is locked after a while without signing in. Ask an Admin to unlock it.'
    : r.onboarding_locked || r.academy_locked || r.agreement_locked ? 'Finish your onboarding first (the academy, your agreement and the team groups): your first tab takes you to each step. Your work opens when it is done.' : null;

/** The staff member's tabs (REQ-844): the website staff top bar (features/top-bar/links.ts) for the function the screens
 *  work in; held staff get their portal home only. */
export function staffTabs(r: Roles | null): TopLink[] {
  if (!r || (!r.va && !r.field)) return [];
  const held = !!(r.onboarding_locked || r.academy_locked || r.agreement_locked || r.inactive_locked);
  const home: TopLink = r.va ? { href: '/staff', label: 'To do', icon: 'todo' } : { href: '/staff/field', label: 'Today', icon: 'todo' };
  if (held) return [home];
  const fns = [...(r.va_functions ?? (r.va ? [r.va] : [])), ...(r.field ? ['field'] : [])];
  const links = staffTop(r.va, fns).slice(0, WORK_TABS.length);
  return links.length ? links : [home];
}
