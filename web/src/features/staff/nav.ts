import { STAFF_HUBS, STAFF_SECTIONS, hubsFor, pagesOf, sectionItems, sectionLink, sectionsFor, type Hub, type Section } from '../admin/hubs.ts';

// The staff portal's one navigation (0197; the owner, October 30, 2026: "Instead of /va and /field it's just /staff"): the
// groups of every function the person holds, in one menu. A person with Sales and field work sees the Sales pages and their
// field jobs together. A page that two held functions share is listed once (its first group). The pages check the function
// themselves (vaPage, requireStaff); the menu only shows what the person can open.
export type StaffFn = 'cs' | 'fleet' | 'finance' | 'sales' | 'growth' | 'field';
export type OfficeFn = Exclude<StaffFn, 'field'>;
export interface NavLink { href: string; label: string; key?: string; /** a page group's other addresses (r27) */ also?: string[]; /** a section (r27): resolved per person */ sec?: string }
export interface NavGroup { key: string; label: string; links: NavLink[] }

export const OFFICE_FNS: OfficeFn[] = ['cs', 'fleet', 'finance', 'sales', 'growth'];

/** A section's menu link, resolved for the person in staffNav (its first page they can open that is not already a link). */
const sec = (key: string, label?: string, k?: string): NavLink => ({ href: '', label: label ?? key, sec: key, ...(k ? { key: k } : {}) });

export const STAFF_FN_LABEL: Record<StaffFn, string> = { cs: 'Customer service', fleet: 'Fleet', finance: 'Finance', sales: 'Sales', growth: 'Growth', field: 'Field work' };

// The menu of each role (r27 audit, the owner on November 1, 2026: "Lots of the tabs under admin and under each staff
// account are redundant and can be merged", then "i think u can reduce staff menu links even further"). The same few
// anchors for every office role: To do (the home; Today at a glance is its tab), the role's most frequent jobs, one
// "More ..." link for the rest of its work (a section, features/admin/hubs.ts STAFF_SECTIONS: a row of its pages on top),
// Bookings and Me. r27 consolidation (November 2, 2026): at most five links a role; actions (Send an offer, New quote, Add a
// rental, Report a problem) are buttons on their page (STAFF_ACTIONS); Live visitors and Live chat are one Visitors page;
// Fleet and Field work have their map; Sales has Marketing (the Marketplace from their own profile, 0510). A person holding several functions sees each role's
// group, a page once. REQ-152 (Nov 28, the owner: "super overbuilt with very redundant pages ... Not just in the admin, but
// across staff as well"): a role's group is its section (STAFF_SECTIONS): every page of the role in at most seven links, no
// shortcut repeated under a "More" link, a group's other pages as tabs on top. docs/changes/2026-11-29-portal-simplify.md.
export const STAFF_GROUPS: NavGroup[] = [
  { key: 'today', label: 'To do', links: [sec('todo', 'To do', 't')] },
  { key: 'cs', label: 'Customer service', links: [sec('cs', 'Customer service')] },
  { key: 'sales', label: 'Sales', links: [sec('sales', 'Sales')] },
  { key: 'fleet', label: 'Fleet', links: [sec('fleet', 'Fleet')] },
  { key: 'finance', label: 'Finance', links: [sec('finance', 'Finance')] },
  // REQ-682: the Growth operator (marketing, ads, SEO, leads, the salespeople, the town hall, the Admin weekly call, each car's numbers)
  { key: 'growth', label: 'Growth', links: [sec('growth', 'Growth')] },
  // r35 part X: the field portal's four tabs (Camera is on the bar, Cars now and the map are links on Today)
  { key: 'field', label: 'Field work', links: [{ href: '/staff/field', label: 'Today', also: ['/staff/field/camera', '/staff/field/now', '/staff/field/map', '/staff/field/help', '/staff/field/check-ins', '/staff/field/check-in'] }, { href: '/staff/messages', label: 'Messages' }, { href: '/staff/field/shifts', label: 'My shifts' }, { href: '/staff/field/pay', label: 'My pay', also: ['/staff/field/hours'] }, { href: '/staff/field/training', label: 'Training', also: ['/staff/field/guide'] }] },
  { key: 'bookings', label: 'Bookings', links: [sec('bookings', 'Bookings', 'b')] },
  { key: 'me', label: 'Me', links: [sec('me', 'Me')] }
];

// which functions show each group
const SHOWN: Record<string, StaffFn[]> = {
  today: OFFICE_FNS, cs: ['cs'], sales: ['sales'], fleet: ['fleet'], finance: ['finance'], growth: ['growth'], bookings: ['cs', 'fleet', 'finance', 'sales'], me: [...OFFICE_FNS, 'field'], field: ['field']
};
// the keyboard shortcuts of a role's links
const KEYS: Record<string, string> = { '/staff/requests': 'r', '/staff/visitors': 'v' };
// pages outside a role's section that its menu link also covers (the Marketing page's own tabs, the old Money addresses)
const ALSO: Record<string, string[]> = { '/staff/marketing': ['/staff/marketplace', '/staff/marketing/seo', '/staff/marketing/emails', '/staff/marketing/calendar', '/staff/marketing/promos', '/staff/marketing/presence'], '/staff/money': ['/staff/payments', '/staff/reconciliation'] };
// field pages that the office pages already give a person who also holds an office function (Add a rental, My sales, Profile)
const FIELD_ALONE = new Set(['/staff/field/rentals/new', '/staff/field/sales', '/staff/field/profile']);

/** The functions in a stable order (office functions as held, field work last), unknown values dropped. */
export function heldFunctions(fns: readonly string[] | null | undefined): StaffFn[] {
  const known = new Set<string>([...OFFICE_FNS, 'field']);
  const out = [...new Set((fns ?? []).filter((f) => known.has(f)))] as StaffFn[];
  return [...out.filter((f) => f !== 'field'), ...out.filter((f) => f === 'field')];
}

/** A person's page groups: the tabs of their functions (an office holder's field tabs without the pages the office gives). */
export function staffHubs(fns: readonly string[] | null | undefined): Hub[] {
  const held = heldFunctions(fns);
  const office = held.some((f) => f !== 'field');
  // REQ-1187: a page two of the person's roles group differently (Check-in visits under Cars for customer service, under
  // Field jobs for Fleet) is shown once, in its first group
  const seen = new Set<string>();
  return hubsFor(STAFF_HUBS, held).map((h) => {
    const tabs = h.tabs.filter((t) => !(office && FIELD_ALONE.has(t.href)) && !seen.has(t.href));
    for (const t of tabs) seen.add(t.href);
    return { ...h, tabs };
  }).filter((h) => h.tabs.length > 0);
}

/** A person's sections: the pages of their functions, in the order their roles come. */
export function staffSections(fns: readonly string[] | null | undefined): Section[] {
  const held = heldFunctions(fns);
  const office = held.some((f) => f !== 'field');
  const order = ['todo', ...held, 'bookings', 'me'];
  return sectionsFor(STAFF_SECTIONS, staffHubs(held), held, (h) => office && FIELD_ALONE.has(h))
    .filter((x) => order.includes(x.key)).sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
}

/** The menu for a person holding these functions. R51 (5201): a manager also has My team, before Me. */
export function staffNav(fns: readonly string[] | null | undefined, opts: { manager?: boolean } = {}): NavGroup[] {
  const held = heldFunctions(fns);
  const office = held.some((f) => f !== 'field');
  const hubs = staffHubs(held);
  const sections = staffSections(held);
  const seen = new Set<string>();
  const out: NavGroup[] = [];
  for (const g of STAFF_GROUPS) {
    if (!SHOWN[g.key]!.some((f) => held.includes(f))) continue;
    const direct = g.links.filter((l) => !l.sec).map((l) => l.href);
    const role = (OFFICE_FNS as string[]).includes(g.key);
    const links = g.links.flatMap((l): Array<NavLink | null> => {
      if (!l.sec) return [l];
      // a role's group: its section's items, each a link (a page group opens on its first tab, current on all of them)
      if (role) {
        const s = sections.find((x) => x.key === l.sec);
        return s ? sectionItems(s, hubs).map((i) => ({ href: i.href, label: i.label, also: [...new Set([...(i.hub ? pagesOf(i.hub).map((t) => t.href) : i.paths), ...(ALSO[i.href] ?? [])])], ...(KEYS[i.href] ? { key: KEYS[i.href] } : {}) })) : [];
      }
      const x = sectionLink(sections, hubs, l.sec, l.label, direct);
      return [x ? { ...x, ...(l.key ? { key: l.key } : {}) } : null];
    }).filter((l): l is NavLink => !!l && !(office && FIELD_ALONE.has(l.href)) && !seen.has(l.href));
    for (const l of links) seen.add(l.href);
    // 6405 (REQ-873): a manager has My team before Me; any other staff member has Add a salesperson in Me. An office holder
    // has My team as a tab of My numbers instead (REQ-431: a menu link of its own put customer service at 11, over 10).
    if (g.key === 'me' && opts.manager && !office) out.push({ key: 'team', label: 'My team', links: [{ href: '/staff/team', label: 'My team' }] });
    if (g.key === 'me' && !opts.manager && !office) links.push({ href: '/staff/team', label: 'Add a salesperson' });
    // REQ-152: a role group left with one link (its other pages are another held role's) is that link, by its own name
    if (links.length) out.push(role && links.length === 1 ? { ...g, label: links[0]!.label, links } : { ...g, links });
  }
  return out;
}

/** Where the portal opens: the work queue with an office function, else the field jobs. */
export const staffHome = (fns: readonly string[] | null | undefined): string => (heldFunctions(fns).some((f) => f !== 'field') ? '/staff' : '/staff/field');

/** The functions on a staff profile row: its set (0197), else the older columns (a page reading an older row). */
export function profileFunctions(p: { functions?: unknown; va_function?: unknown; cover_functions?: unknown; field_function?: unknown }): StaffFn[] {
  if (Array.isArray(p.functions) && p.functions.length) return heldFunctions(p.functions as string[]);
  return heldFunctions([...(p.va_function ? [String(p.va_function)] : []), ...(Array.isArray(p.cover_functions) ? (p.cover_functions as string[]) : []), ...(p.field_function ? ['field'] : [])]);
}
