'use client';
import { useSyncExternalStore, type ReactNode } from 'react';
import Link from '@/components/Link';

const HOMES: Array<[string, string, string]> = [['/staff', '/staff', 'Go to To do'], ['/admin', '/admin', 'Go to Overview'], ['/owner', '/owner', 'Go to your owner portal'], ['/investor', '/investor', 'Go to your investor portal'], ['/account', '/account', 'Go to your account']];
const still = () => () => {};

/** REQ-1516: a portal page this person may not open is refused by the portal's layout, so the site's own "not found" page answers
 *  (with a real 404). There the way on is back to their portal, never the fleet to rent. Read in the browser: the page may be built ahead. */
export function NotFoundWays({ children }: { children: ReactNode }) {
  const p = useSyncExternalStore(still, () => window.location.pathname, () => '');
  const home = HOMES.find(([h]) => p === h || p.startsWith(`${h}/`));
  if (!home) return <>{children}</>;
  return <><p>The record may have been removed, or your role does not include this page.</p><p className="row"><Link className="btn btn--primary btn--lg" href={home[1]}>{home[2]}</Link></p></>;
}
