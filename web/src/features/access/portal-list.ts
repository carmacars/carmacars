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
