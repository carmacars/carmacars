// REQ-143 (Nov 28): the top bar of Admin and staff shows the most used pages as their own buttons, beside Alerts and
// Account. REQ-145: Insurance is one of them for Admin and for the staff functions that may open it
// (server/portal-access.ts STAFF_ONLY.insurance: finance, cs). Pure: TopLinks and the unit tests read it.

export type TopIcon = 'todo' | 'bookings' | 'insurance' | 'visitors' | 'requests' | 'jobs' | 'map' | 'checks' | 'money' | 'owners' | 'sales' | 'shifts' | 'pay' | 'camera' | 'checkin';
/** A top bar button. `count`: the key of the number shown on it (the frame's counts). */
export interface TopLink { href: string; label: string; icon: TopIcon; count?: string }

/** At most four buttons beside Alerts and Account: the bar fits a 375px phone on one row. */
export const TOP_MAX = 4;

export const ADMIN_TOP: TopLink[] = [
  { href: '/admin', label: 'To do', icon: 'todo' },
  { href: '/admin/bookings', label: 'Bookings', icon: 'bookings' },
  { href: '/admin/insurance-replacements', label: 'Insurance', icon: 'insurance' },
  { href: '/admin/visitors', label: 'Visitors', icon: 'visitors', count: '/admin/visitors' }
];

const TODO: TopLink = { href: '/staff', label: 'To do', icon: 'todo', count: '/staff' };
const INSURANCE: TopLink = { href: '/staff/insurance-replacements', label: 'Insurance', icon: 'insurance' };
const VISITORS: TopLink = { href: '/staff/visitors', label: 'Visitors', icon: 'visitors', count: '/staff/visitors' };
/** REQ-1390: field work's check-ins and check-outs, one tap from the bar; its number is what is due today or late. */
export const CHECK_IN: TopLink = { href: '/staff/field/check-in', label: 'Check-in', icon: 'checkin', count: '/staff/field/check-in' };
const REQUESTS: TopLink = { href: '/staff/requests', label: 'Requests', icon: 'requests' };

/** Each staff function's most used pages (its menu group's first links, features/staff/nav.ts). */
export const STAFF_TOP: Record<'cs' | 'sales' | 'fleet' | 'finance' | 'field', TopLink[]> = {
  cs: [TODO, REQUESTS, INSURANCE, VISITORS],
  sales: [TODO, REQUESTS, VISITORS, { href: '/staff/my-sales', label: 'My sales', icon: 'sales' }],
  fleet: [TODO, { href: '/staff/fleet', label: 'Jobs', icon: 'jobs' }, { href: '/staff/fleet/map', label: 'Map', icon: 'map' }, { href: '/staff/checks', label: 'Checks', icon: 'checks' }],
  finance: [TODO, { href: '/staff/money', label: 'Money', icon: 'money' }, INSURANCE, { href: '/staff/owner-money?tab=invoices', label: 'Owners', icon: 'owners' }],
  field: [{ href: '/staff/field', label: 'Today', icon: 'todo' }, CHECK_IN, { href: '/staff/field/camera', label: 'Camera', icon: 'camera' }, { href: '/staff/field/shifts', label: 'Shifts', icon: 'shifts' }, { href: '/staff/field/pay', label: 'My pay', icon: 'pay' }]
};

/** REQ-984: on a phone the bar keeps the first two links, Messages, Alerts and Menu. A person with field work keeps three:
 *  Check-in (REQ-1390) is the third button beside an office function, and Camera (REQ-953, REQ-1307) is the third of the field bar. */
export const phoneKeep = (links: readonly TopLink[]): number => links[0]?.href === '/staff/field' || links[2]?.icon === 'checkin' ? 3 : 2;

/** At most six buttons for a person who holds two or more staff functions (a desktop bar has room; a phone keeps the first two). */
export const TOP_MAX_COMBINED = 6;

/** The buttons of a staff member. One function: its own buttons (a person who also holds customer service or finance keeps
 *  Insurance, REQ-145, in place of the last one). REQ-1240 (the owner Dec 16: "it's still not combining the menus ... it should
 *  just show one combined one"): two or more functions, one bar: To do once, then each function's first two buttons in turn
 *  (office functions as held, field work last), the same page never twice. `current` only picks the single-function bar. */
export function staffTop(current: string | null | undefined, held: readonly string[]): TopLink[] {
  const fns = held.filter((f, i) => f in STAFF_TOP && held.indexOf(f) === i) as Array<keyof typeof STAFF_TOP>;
  if (fns.length > 1) {
    const ordered = [...fns.filter((f) => f !== 'field'), ...fns.filter((f) => f === 'field')];
    const out: TopLink[] = [];
    const add = (l: TopLink) => { if (out.length < TOP_MAX_COMBINED && !out.some((o) => o.href === l.href)) out.push(l); };
    if (ordered.some((f) => f !== 'field')) add(TODO);
    for (const f of ordered) STAFF_TOP[f].filter((l) => l !== TODO).slice(0, 2).forEach(add);
    for (const f of ordered) STAFF_TOP[f].forEach(add);
    // REQ-1390: with field work, Check-in is the third button whatever the other functions are
    if (!fns.includes('field')) return out;
    const rest = out.filter((l) => l !== CHECK_IN);
    return [...rest.slice(0, 2), CHECK_IN, ...rest.slice(2)].slice(0, TOP_MAX_COMBINED);
  }
  const fn = (current && current in STAFF_TOP ? current : held.find((f) => f in STAFF_TOP)) as keyof typeof STAFF_TOP | undefined;
  if (!fn) return [];
  const links = STAFF_TOP[fn];
  if (fn === 'field' || links.includes(INSURANCE) || !held.some((f) => f === 'cs' || f === 'finance')) return links;
  return [...links.slice(0, TOP_MAX - 1), INSURANCE];
}

/** The button current on this page: the longest address the page is on or under ('/admin' and '/staff' only exactly). */
export function topCurrent(links: TopLink[], path: string): TopLink | null {
  let best: TopLink | null = null;
  for (const l of links) {
    const p = l.href.split('?')[0]!;
    const hit = p === '/admin' || p === '/staff' || p === '/staff/field' ? path === p : path === p || path.startsWith(`${p}/`);
    if (hit && (!best || p.length > best.href.split('?')[0]!.length)) best = l;
  }
  return best;
}

// REQ-984 (the co-owner doc 2 edit 36: "Create button for common tasks (offer, invoice, payment)"): the Create button of the
// top bar, the common starts of each role in one place. Each opens the page where the task is done (the same pages as
// the buttons on Bookings and Requests). `fns`: the staff functions it is for. REQ-976 to 978 (the co-owner doc 2 edits 19, 25,
// 20, 26): Record a payment opens Finance > Record a payment; New invoice, Log a receipt and New claim are here too.
export interface CreateLink { href: string; label: string; fns?: string }
export const ADMIN_CREATE: CreateLink[] = [
  { href: '/admin/offers/new', label: 'Send an offer' },
  { href: '/admin/invoices/new', label: 'New owner invoice' },
  { href: '/admin/finance?tab=record', label: 'Record a payment' },
  { href: '/admin/finance?tab=invoices&new=1', label: 'New invoice' },
  { href: '/admin/expenses', label: 'Log a receipt' },
  { href: '/admin/company-claims?claim=new', label: 'New claim' },
  { href: '/admin/bookings/new', label: 'Add a rental' },
  { href: '/admin/messages?new=1', label: 'New message' }
];
export const STAFF_CREATE: CreateLink[] = [
  { href: '/staff/offers/new', label: 'Send an offer', fns: 'cs sales' },
  { href: '/staff/quotes/new', label: 'New quote', fns: 'cs fleet finance sales' },
  { href: '/staff/owner-money?tab=invoices', label: 'Owner invoices', fns: 'finance' },
  { href: '/staff/finance?tab=record', label: 'Record a payment', fns: 'finance' },
  { href: '/staff/finance?tab=invoices&new=1', label: 'New invoice', fns: 'finance' },
  { href: '/staff/expenses', label: 'Log a receipt', fns: 'finance fleet' },
  { href: '/staff/company-claims?claim=new', label: 'New claim', fns: 'finance fleet' },
  { href: '/staff/bookings/new', label: 'Add a rental', fns: 'cs fleet finance sales' },
  { href: '/staff/field/rentals/new', label: 'Add a rental', fns: 'field' },
  // REQ-1239: the field portal's Add > Money spent form (the receipt photo, REQ-977's receipt flow), from the + menu
  { href: '/staff/field?add=money', label: 'Upload a receipt', fns: 'field' },
  { href: '/staff/messages?new=1', label: 'New message', fns: 'cs fleet finance sales growth field' }
];
/** A staff member's Create items: those of the functions held, one per label (office Add a rental before the field one). */
export function staffCreate(held: readonly string[]): CreateLink[] {
  const seen = new Set<string>();
  return STAFF_CREATE.filter((l) => (!l.fns || l.fns.split(' ').some((f) => held.includes(f))) && !seen.has(l.label) && (seen.add(l.label), true));
}
