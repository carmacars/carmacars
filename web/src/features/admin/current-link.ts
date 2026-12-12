import type { NavGroup, NavLink } from './nav-groups.ts';

// The link of the page shown (plain, so the unit tests read it; GroupNav renders the menu)
function matches(path: string, query: string, href: string): boolean {
  const [p, q] = href.split('?');
  if (q) return path === p && query.includes(q);
  return path === p || (p !== '/admin' && p !== '/staff' && path.startsWith(`${p}/`));
}

/** The link of the page shown: the most specific match (/admin/bookings/new over /admin/bookings). */
export function currentLink(groups: NavGroup[], path: string, query: string): { group: NavGroup | null; link: NavLink | null } {
  let best: { group: NavGroup | null; link: NavLink | null; len: number } = { group: null, link: null, len: -1 };
  for (const g of groups) for (const l of g.links) {
    if (matches(path, query, l.href) && l.href.length > best.len) best = { group: g, link: l, len: l.href.length };
    // a page group's other addresses: as specific as the address itself
    // REQ-152: an address with a tab value (/staff/money?tab=deposits) is current only on that tab
    for (const a of l.also ?? []) if (matches(path, a.includes('?') ? query : '', a) && a.length > best.len) best = { group: g, link: l, len: a.length };
  }
  return { group: best.group, link: best.link };
}

