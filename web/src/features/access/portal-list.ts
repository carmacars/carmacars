// The portals a person has, their names and what each holds (0720). No imports: the website (src/server/portals.ts, the
// "Choose a portal" page) and the native app's chooser (apps/carmacars-native, REQ-844) read this one copy.
export type PortalKey = 'admin' | 'va' | 'field' | 'investor' | 'owner' | 'account';
export interface PortalLink { key: PortalKey; label: string; href: string; fn?: string }
/** What a portal list needs of the account's roles (src/server/door.ts Roles has these and more). */
export interface PortalRoles { admin?: boolean; va?: string | null; va_functions?: string[] | null; field?: boolean; investor?: boolean; owner?: boolean; renter?: boolean }

export const PORTAL_LABEL: Record<PortalKey, string> = {
  admin: 'Admin', va: 'Staff portal', field: 'Staff portal', investor: 'Investor portal', owner: 'Owner portal', account: 'My rentals'
};
export const FN_NAME: Record<string, string> = { finance: 'Finance', fleet: 'Fleet', cs: 'Customer service', sales: 'Sales' };
export const PORTAL_HOME: Record<PortalKey, string> = { admin: '/admin', va: '/staff', field: '/staff/field', investor: '/investor', owner: '/owner', account: '/account' };
export const PORTAL_WHAT: Record<PortalKey, string> = {
  admin: 'Bookings, fleet, owners, money and every setting.',
  va: 'Your work queue, bookings and the tools of your function.',
  field: 'Your field jobs: deliveries, returns and inspections.',
  investor: 'Your statements, payments and updates.',
  owner: 'Your cars, bookings, statements and payouts.',
  account: 'Your bookings, documents and receipts.'
};

/** Each portal's line icon (24 by 24, stroked), drawn by the web cards and the app's. */
export const PORTAL_ICON: Record<PortalKey, string> = {
  admin: 'M12 3l7 3v5c0 4.5-3 8.3-7 9.5-4-1.2-7-5-7-9.5V6l7-3zM9 12l2 2 4-4',
  va: 'M4 7h16v12H4zM9 7V5h6v2M4 12h16',
  field: 'M12 21s-6-5.6-6-10.5A6 6 0 0 1 18 10.5C18 15.4 12 21 12 21zM12 12.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  investor: 'M4 19h16M6 16V11M10 16V7M14 16v-5M18 16V5',
  owner: 'M5 16h14l-1.4-5.2A2 2 0 0 0 15.7 9H8.3a2 2 0 0 0-1.9 1.8L5 16zM5 16v2.5M19 16v2.5M8 13h.01M16 13h.01',
  account: 'M7 4h10v16l-5-3-5 3V4zM10 9h4'
};

/** Every portal the person has, in this order: Admin, staff (every function, field work included), investor, owner, rentals
 *  (never for an Admin). */
export function portalsFor(r: PortalRoles): PortalLink[] {
  const out: PortalLink[] = [];
  if (r.admin) out.push({ key: 'admin', label: PORTAL_LABEL.admin, href: '/admin' });
  // one staff portal (0197) for every kind of staff work: office functions and field work alike; it opens on the work
  // queue with an office function, else on the field jobs (its own switcher picks the function)
  if (r.va || r.field) out.push({ key: 'va', label: PORTAL_LABEL.va, href: r.va ? '/staff' : '/staff/field' });
  if (r.investor) out.push({ key: 'investor', label: PORTAL_LABEL.investor, href: '/investor' });
  if (r.owner) out.push({ key: 'owner', label: PORTAL_LABEL.owner, href: '/owner' });
  // 0720 (the owner, November 7): an Admin account never gets the renter portal, even with a renter profile (the shared
  // admin login rents too); the profile and its bookings stay on file
  if (r.renter && !r.admin) out.push({ key: 'account', label: PORTAL_LABEL.account, href: '/account' });
  return out;
}

/** A portal's card on "Choose a portal": its icon, what is there and the person's role in it. */
export function portalCard(p: PortalLink, r: PortalRoles): PortalLink & { icon: PortalKey; what: string; role: string } {
  const fieldOnly = p.key === 'va' && p.href === '/staff/field';
  const staffRole = [...(r.va_functions ?? (r.va ? [r.va] : [])).map((f) => FN_NAME[f] ?? f), ...(r.field ? ['Field work'] : [])].join(', ');
  const role = p.key === 'admin' ? 'Admin' : p.key === 'va' ? `Staff: ${staffRole || 'Staff'}` : p.key === 'investor' ? 'Investor' : p.key === 'owner' ? 'Car owner' : 'Renter';
  return { ...p, icon: fieldOnly ? 'field' : p.key, what: PORTAL_WHAT[fieldOnly ? 'field' : p.key], role };
}

/** The cards, the last-used portal first (the rest keep their usual order). */
export function orderCards<T extends { key: string }>(cards: T[], last: string | null | undefined): T[] {
  const i = cards.findIndex((c) => c.key === last);
  return i > 0 ? [cards[i]!, ...cards.slice(0, i), ...cards.slice(i + 1)] : cards;
}

/** The words of the "Choose a portal" page (web and app). */
export const CHOOSE_PORTAL = {
  title: 'Choose a portal',
  signedInAs: 'Signed in as',
  lastUsed: 'Last used',
  passwordSaved: 'Password saved',
  passwordSavedBody: 'You are signed in with your new password.',
  none: 'This account has no portal yet. If CarmaCars invited you, ask the person who did to check your role. To rent a car,',
  noneLink: 'browse the fleet',
  admin: 'As an Admin you can also open any portal as one of its people:',
  adminLink: 'Admin > Portals'
} as const;
