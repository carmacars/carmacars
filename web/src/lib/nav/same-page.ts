// Clicks must not throw the page back to the top (Release 27, the owner: "Button clicks still scroll up, fix that
// everywhere"). Next.js scrolls to the top on every navigation, including one to the same page with other search
// parameters (a tab, a filter, a page of results, a sort). `staysOnPage` says whether a target is the page we are on, so
// the shared Link (components/Link.tsx) passes scroll={false} and router calls use `scrollOption`. A real navigation to
// another page still goes to the top, and a link with a #hash keeps the browser's own scroll to it. No imports.

type Target = string | { pathname?: string | null; query?: unknown; hash?: string | null; search?: string | null } | null | undefined;

/** The path of a target relative to the current path ('' when the target is only a query or a hash). */
function pathOf(href: Target): { path: string | null; hash: boolean } {
  if (href === null || href === undefined) return { path: null, hash: false };
  if (typeof href !== 'string') return { path: href.pathname ?? '', hash: !!href.hash };
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) return { path: null, hash: false }; // another site, mailto:, tel:
  const hash = href.includes('#');
  const noHash = href.split('#')[0] ?? '';
  return { path: noHash.split('?')[0] ?? '', hash };
}

/** Is `href` the page we are on (the same path, only the query differs or is cleared)? Targets with a #hash and other
 * sites are not: they keep the default. `current` is the pathname of the page. */
export function staysOnPage(href: Target, current: string | null | undefined): boolean {
  const { path, hash } = pathOf(href);
  if (path === null || hash || !current) return false;
  if (path === '') return true;
  const norm = (p: string) => (p.length > 1 ? p.replace(/\/+$/, '') : p);
  return norm(path) === norm(current);
}

/** For router.push / router.replace: `{ scroll: false }` when the target is the page we are on, else the default. */
export function scrollOption(to: string, current: string | null | undefined = typeof window === 'undefined' ? null : window.location.pathname): { scroll: boolean } {
  return { scroll: !staysOnPage(to, current) };
}

/** REQ-864 (BR-478): the id a link jumps to when it only adds a #hash to the page we are on (the same path and the same
 * search, or no path and no search), else null. "Send the offer" on the review tab links to ?tab=review#rv-send: once the
 * hash was in the address bar, a second click changed nothing and the button looked dead. */
export function samePageHash(href: Target, loc: { pathname: string; search: string } | null | undefined): string | null {
  if (!loc || typeof href !== 'string' || !href.includes('#')) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) return null;
  const [rest = '', id = ''] = href.split('#');
  if (!id) return null;
  if (rest === '') return decodeURIComponent(id);
  const [path = '', query = ''] = rest.split('?');
  const norm = (p: string) => (p.length > 1 ? p.replace(/\/+$/, '') : p);
  if (path !== '' && norm(path) !== norm(loc.pathname)) return null;
  const want = new URLSearchParams(query); const have = new URLSearchParams(loc.search);
  want.sort(); have.sort();
  if (path === '' && query === '') return decodeURIComponent(id);
  return want.toString() === have.toString() ? decodeURIComponent(id) : null;
}

/** REQ-1059: the browser refused an address write because the page wrote too often (Safari: "Attempt to use
 *  history.replaceState() more than 100 times per 10 seconds", a SecurityError; Chrome only warns). */
export function historyThrottled(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { name?: string }).name === 'SecurityError' && /more than \d+ times/.test(String((e as { message?: string }).message));
}
