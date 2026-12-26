// Where a link opens in the app: a universal link or app link to carmacars.ca, a tapped alert's page, or where a server
// action says the site would go next. Pages the app has natively open as screens; every other page of the site (the
// Admin portal's long tail, guides, terms) opens in the in-app browser. Imports only the slice files beside it (REQ-844:
// each screen group maps its own paths in links-<group>.ts; they import nothing).
import { pagesTarget } from './links-pages.ts';
import { pagesbTarget } from './links-pagesb.ts';
import { bookTarget } from './links-book.ts';
import { renterTarget } from './links-renter.ts';
import { accountTarget } from './links-account.ts';
import { authTarget } from './links-auth.ts';
import { OWNER_CARS_PATHS } from './native-paths/owner-cars.ts';
import { OWNER_MONEY_PATHS } from './native-paths/owner-money.ts';
import { OWNER_DOCS_PATHS } from './native-paths/owner-docs.ts';
import { OWNER_ACCOUNT_PATHS } from './native-paths/owner-account.ts';
import { INVESTOR_PATHS } from './native-paths/investor.ts';
/** REQ-844 slice 4: the owner and investor screens live at the site's own paths. */
/** Owner and investor file downloads (route.ts on the site, a PDF or a sheet): they open as files, never as a screen. */
const FILE_PATHS: RegExp[] = [/^\/owner\/documents\/(witnessed\/[^/]+|forms\/[^/]+(\/(template|signed))?|[0-9a-f-]{36})$/, /^\/investor\/(documents\/(library\/)?[^/]+|model\/(excel|pdf)|statements\/year\/\d{4})$/];
const SAME_PATH: RegExp[] = [...OWNER_CARS_PATHS, ...OWNER_MONEY_PATHS, ...OWNER_DOCS_PATHS, ...OWNER_ACCOUNT_PATHS, ...INVESTOR_PATHS];
import { adminTarget } from './links-admin.ts';
export type Target = { kind: 'screen'; href: string } | { kind: 'web'; path: string } | null;

const HOSTS = ['carmacars.ca', 'www.carmacars.ca'];
/** The public pages the app draws (the mobile API's PAGES, without home). */
const PAGES = ['how-it-works', 'faq', 'contact', 'about', 'requirements', 'delivery', 'list-your-car', 'deals', 'airport-car-rental', 'careers', 'guides', 'terms', 'privacy', 'cancellation-policy'];
const NUMBER = '[A-Za-z]{1,4}-[0-9A-Za-z]{1,12}';
/** The portals the screen route draws (web/src/server/mobile/routes.ts checks the same list). */
export const PORTAL = /^\/(staff|staff-restore|admin|owner|investor|account|partners)(\/|$)/;
/** The app's screen of a portal page: its path and query, without the #part. */
export const screenHref = (full: string): string => `/s?path=${encodeURIComponent(full.split('#')[0] ?? full)}`;
/** The person's own Messages page is the app's Messages screen (with the tab bar), not the website's page: for one with a
 *  single portal only, because that screen shows the conversations of the portal they work in. */
export function ownMessages(href: string, roles: { admin?: boolean; va?: boolean; field?: boolean; owner?: boolean } | null | undefined): string {
  if (!roles || roles.admin || roles.va || roles.field) return href;
  return href === screenHref(roles.owner ? '/owner/messages' : '/account/messages') ? '/inbox' : href;
}
const TRIP_PAGES: Record<string, string> = { checkout: 'sign', sign: 'sign', pay: 'pay', verify: 'verify', pickup: 'checkin', returned: 'checkout', extend: 'extend' };

/** A path of the site from a link, or null for anything else (another site, a script URL, a path with odd characters). */
export function sitePath(raw: string | null | undefined, hosts: readonly string[] = HOSTS): string | null {
  const s = (raw ?? '').trim();
  if (!s) return null;
  let p: string;
  if (s.startsWith('/') && !s.startsWith('//') && !s.startsWith('/\\')) p = s;
  else if (/^carmacars:\/\//i.test(s)) p = '/' + s.replace(/^carmacars:\/\/\/?/i, '');
  else {
    const m = /^https:\/\/([^/?#@:]+)(\/[^\s]*)?$/i.exec(s);
    if (!m || !hosts.includes(m[1]!.toLowerCase())) return null;
    p = m[2] ?? '/';
  }
  return /^\/[^\\\s]*$/.test(p) && !/[\u0000-\u001f]/.test(p) ? p : null;
}

/** A link pressed on the portal page `path`: the full site path it means, and the part (#id) of this same page it jumps to.
 *  "#deposits" and "?tab=x" belong to the page shown (REQ-1039, Dec 23: the "#" figure tiles of Finance did nothing). */
export function onPage(href: string, path: string): { full: string; to: string; hash: string | null } | null {
  const base = path.split(/[?#]/)[0]!;
  const full = sitePath(href.startsWith('?') ? `${base}${href}` : href.startsWith('#') ? `${path.split('#')[0]}${href}` : href);
  if (!full || !PORTAL.test(full) || full.split(/[?#]/)[0] !== base) return null;
  const [to = full, hash] = full.split('#');
  return { full, to, hash: hash ? decodeURIComponent(hash) : null };
}

/** The screen for a path of the site, or the in-app browser. */
export function targetFor(raw: string | null | undefined, hosts?: readonly string[]): Target {
  const full = sitePath(raw, hosts);
  if (!full) return null;
  const path = (full.split(/[?#]/)[0] ?? '/').replace(/\/+$/, '') || '/';
  const hash = full.includes('#') ? full.slice(full.indexOf('#') + 1) : '';
  let m: RegExpExecArray | null;
  // REQ-844 slice 1: each screen group's own paths first
  const slice = renterTarget(path, full, hash) ?? bookTarget(path, full, hash) ?? accountTarget(path, full, hash) ?? authTarget(path, full, hash) ?? pagesTarget(path, full, hash) ?? pagesbTarget(path, full, hash) ?? adminTarget(path, full, hash);
  if (slice) return { kind: 'screen', href: slice };
  if (path === '/' || path === '/app') return { kind: 'screen', href: '/' };
  if (path === '/cars') {
    const q = new URLSearchParams(full.includes('?') ? full.slice(full.indexOf('?') + 1).split('#')[0] : '');
    const from = q.get('from'); const to = q.get('to');
    return { kind: 'screen', href: from && to && /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) ? `/cars?from=${from}&to=${to}` : '/cars' };
  }
  // REQ-844: the public pages are native screens drawn from the site's own blocks
  if (PAGES.includes(path.slice(1))) return { kind: 'screen', href: `/info/${path.slice(1)}` };
  if ((m = /^\/deals\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(path))) return { kind: 'screen', href: `/deal/${m[1]}` };
  if ((m = new RegExp(`^/cars/([a-z0-9-]{1,120})$`).exec(path))) return { kind: 'screen', href: `/car/${m[1]}` };
  if (path === '/account' || path === '/account/bookings') return { kind: 'screen', href: '/trips' };
  if ((m = new RegExp(`^/account/bookings/(${NUMBER})(?:/([a-z-]+))?$`).exec(path))) {
    const n = m[1]!.toUpperCase();
    const sub = m[2];
    if (!sub) return { kind: 'screen', href: `/trip/${n}` };
    // Sign and pay is one page on the site (#pay after signing); two screens here
    if (sub === 'checkout' && hash === 'pay') return { kind: 'screen', href: `/trip/${n}/pay` };
    return TRIP_PAGES[sub] ? { kind: 'screen', href: `/trip/${n}/${TRIP_PAGES[sub]}` } : { kind: 'screen', href: screenHref(full) };
  }
  // REQ-1180: the tracker alerts and the site's sign-up link open the app's own My trackers
  if (path === '/account/trackers') return { kind: 'screen', href: '/trackers' };
  // the alerts settings are in the app's Profile; the profile's own details (address, licence) are edited on the site
  if (path === '/account/notifications') return { kind: 'screen', href: '/profile' };
  // REQ-844 slice 3: staff pages are the website's own pages (the PORTAL line below), not the earlier app-only screens.
  // Slice 4: owner and investor files open as files; their screens live at the site's own paths.
  if (FILE_PATHS.some((r) => r.test(path))) return { kind: 'web', path: full };
  if (SAME_PATH.some((r) => r.test(path))) return { kind: 'screen', href: path };
  if (path === '/sign-in') return { kind: 'screen', href: '/sign-in' };
  // REQ-842: every other portal page (staff, Admin, owner, investor, account, partners) is the page itself, drawn natively
  // from its own tree (the mobile API's screen route; app/s.tsx)
  if (PORTAL.test(path)) return { kind: 'screen', href: screenHref(full) };
  return { kind: 'web', path: full };
}
