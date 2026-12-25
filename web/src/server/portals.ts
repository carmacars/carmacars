import type { Roles } from '@/server/door';
import { landingRole, rolesFor } from '@/features/access/roles';

// The portals a person has, and where sign-in takes them. One list for the sign-in redirect, the "Choose a portal"
// page, the switcher in each portal's frame and the refusal pages (the list itself: src/features/access/portal-list.ts,
// shared with the native app).
export { FN_NAME, PORTAL_HOME, PORTAL_LABEL, portalsFor, type PortalKey, type PortalLink } from '@/features/access/portal-list';

/** Where a person goes after signing in when no page was asked for: the one portal they have, or with several roles the
 *  one used last on this device (r48 ops: one portal with a role switcher, no "Choose a portal" stop), else their first.
 *  Renting counts only when there is nothing else. */
/** REQ-1114 (6684): the restricted page of ended staff still owed money. */
export const PAYEE_HOME = '/staff/my-pay';

export function landingFor(r: Roles, last?: string | null): string {
  // REQ-1114: ended staff still owed money land on My pay, the one page open to them; once paid, one who also rents lands
  // on their rentals (REQ-1283: My pay then only keeps their statements)
  if (r.payee_only && (r.payee_owed || !r.renter) && !rolesFor(r).some((x) => x.key !== 'account')) return PAYEE_HOME;
  return landingRole(rolesFor(r), last);
}

/** A path on this site only (no scheme, no //host), for ?next=. */
export const safeNext = (n: unknown): string | null => (typeof n === 'string' && n.length < 300 && /^\/(?!\/)[\w\-/?=&.%]*$/.test(n) && !n.includes('\\') ? n : null);
