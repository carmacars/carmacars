import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heldFunctions, staffHome, staffHubs, staffNav, staffSections } from './nav.ts';
import { ADMIN_HUBS, STAFF_HUBS, ADMIN_SECTIONS, STAFF_SECTIONS, STAFF_ACTIONS, placeOf, type HubTab } from '../admin/hubs.ts';
import { existsSync, readdirSync } from 'node:fs';
import { GROUPS } from '../admin/nav-groups.ts';
import { sectionItems } from '../admin/hubs.ts';
import { ADMIN_CREATE, ADMIN_TOP, staffCreate, staffTop } from '../top-bar/links.ts';
import { RENTER_MENU } from '../portal/menu.ts';
import { OWNER_CARS_TABS, OWNER_MENU } from '../owner/menu.ts';

// the menu's own links (one tap), and every page one tap from a link (a section's or a group's other pages, r27)
const hrefs = (fns: string[]) => staffNav(fns).flatMap((g) => g.links.map((l) => l.href));
const reach = (fns: string[]) => [...new Set(staffNav(fns).flatMap((g) => g.links.flatMap((l) => [l.href, ...(l.also ?? [])])).flatMap((h) => [h, h.split('?')[0]!]))];
const groups = (fns: string[]) => staffNav(fns).map((g) => g.label);
const count = (fns: string[]) => staffNav(fns).reduce((a, g) => a + g.links.length, 0);
const actions = (fns: string[]) => STAFF_ACTIONS.filter((a) => !a.fns || a.fns.split(' ').some((f) => fns.includes(f)));

test('Sales in person with field work: the Sales jobs and the field jobs in one menu', () => {
  const h = hrefs(['sales', 'field']);
  for (const p of ['/staff/requests', '/staff/marketing', '/staff/field', '/staff/field/shifts', '/staff/field/pay']) assert.ok(h.includes(p), p);
  assert.ok(reach(['sales', 'field']).includes('/staff/visitors'));
  assert.ok(reach(['sales', 'field']).includes('/staff/my-sales'));
  assert.deepEqual(groups(['sales', 'field']), ['To do', 'Sales', 'Field work', 'Bookings', 'Me']);
  // the office pages cover adding a rental, the sales and the profile
  for (const p of ['/staff/field/rentals/new', '/staff/field/sales', '/staff/field/profile']) assert.ok(!reach(['sales', 'field']).includes(p), p);
  // no finance, fleet or customer service pages
  for (const p of ['/staff/money', '/staff/fleet', '/staff/owner-forms']) assert.ok(!reach(['sales', 'field']).includes(p), p);
});

test('field work only: their four tabs, Messages (REQ-982) and Me (my sales, referrals, profile, academy); adding a rental is a button on Sales (r35 part X)', () => {
  assert.deepEqual(groups(['field']), ['Field work', 'Me']);
  assert.equal(count(['field']), 7); // 6405: Add a salesperson is in Me; REQ-982: the Inbox is Messages
  for (const p of ['/staff/field', '/staff/messages', '/staff/field/shifts', '/staff/field/pay', '/staff/field/training']) assert.ok(hrefs(['field']).includes(p), p);
  for (const p of ['/staff/field/sales', '/staff/field/referrals', '/staff/field/profile', '/staff/academy']) assert.ok(reach(['field']).includes(p), p);
  assert.deepEqual(actions(['field']).map((a) => `${a.on} ${a.href}`), ['/staff/field/sales /staff/field/rentals/new']);
  assert.ok(!reach(['field']).includes('/staff'));
});

test('every office role: To do, its group, Bookings and Me', () => {
  assert.deepEqual(groups(['cs']), ['To do', 'Customer service', 'Bookings', 'Me']);
  assert.deepEqual(groups(['finance']), ['To do', 'Finance', 'Bookings', 'Me']);
  assert.ok(!reach(['cs']).some((p) => p.startsWith('/staff/field')));
});

test('a page two functions share is listed once', () => {
  const h = hrefs(['cs', 'sales', 'fleet', 'finance', 'field']);
  assert.equal(h.length, new Set(h).size);
  const cs = staffNav(['cs', 'sales']).find((g) => g.key === 'cs')!;
  assert.ok(cs.links.some((l) => l.href === '/staff/requests' && l.label === 'Requests and offers'));
  // REQ-152: Sales' pages that customer service already has are not repeated in the Sales group
  const sales = staffNav(['cs', 'sales']).find((g) => g.key === 'sales')!;
  assert.ok(!sales.links.some((l) => l.href === '/staff/requests'));
  assert.ok(sales.links.some((l) => l.href === '/staff/marketing'));
});

test('every link is under /staff', () => {
  for (const p of reach(['cs', 'sales', 'fleet', 'finance', 'field'])) assert.match(p, /^\/staff(\/|$)/);
});

test('held functions and the home page', () => {
  assert.deepEqual(heldFunctions(['field', 'sales', 'va', 'sales']), ['sales', 'field']);
  assert.deepEqual(heldFunctions(null), []);
  assert.equal(staffHome(['field']), '/staff/field');
  assert.equal(staffHome(['field', 'fleet']), '/staff');
  assert.deepEqual(staffNav([]), []);
});

test('the academy is one tap from the menu of every staff member (Release 21b): under Me', () => {
  for (const fns of [['cs'], ['field'], ['sales', 'field'], ['cs', 'sales', 'fleet', 'finance', 'field']]) assert.ok(reach(fns).includes('/staff/academy'), fns.join());
});

// REQ-152 (Nov 28): a role's group lists its pages (at most seven, by the day's work); no "More" link. Admin's upgrades
// stay in each role's menu (Visitors for customer service and Sales, Marketing for Sales, the fleet map for Fleet, Owner
// money and Deposits for Finance); actions are buttons on their page.
// REQ-1187 (the owner cards Dec 18 2026): customer service To do, Requests, Customers, Cars, Bookings, Me; Fleet To do, Field
// jobs, Cars, Bookings, Me; Finance To do, Money, Owner money, Tolls and tickets, Expenses, Bookings, Me; Sales To do,
// Requests and offers, Leads, Owners, Marketing, Bookings, Me.
const TOP: Record<string, string[]> = {
  cs: ['/staff/requests', '/staff/unanswered', '/staff/listings'],
  fleet: ['/staff/fleet', '/staff/listings'],
  finance: ['/staff/money', '/staff/owner-money?tab=invoices', '/staff/tolls', '/staff/expenses'],
  sales: ['/staff/requests', '/staff/sales-leads', '/staff/owner-pipeline', '/staff/marketing'],
  field: ['/staff/field', '/staff/messages', '/staff/field/shifts', '/staff/field/pay', '/staff/field/training']
};

test('each role: its group lists its pages in order, at most seven links, the rest one tap away as tabs', () => {
  for (const [fn, jobs] of Object.entries(TOP)) {
    const g = staffNav([fn]).find((x) => x.key === fn)!;
    assert.deepEqual(g.links.map((l) => l.href), jobs, fn);
  }
  // pages that are tabs of a link
  for (const p of ['/staff/renters', '/staff/review-requests', '/staff/owner-forms', '/staff/chauffeur', '/staff/old-photos', '/staff/game-leads', '/staff/unanswered', '/staff/visitors', '/staff/check-ins', '/staff/owners']) assert.ok(reach(['cs']).includes(p), `cs ${p}`);
  for (const p of ['/staff/fleet/map', '/staff/field-hours', '/staff/calendar-sync', '/staff/addons', '/staff/owners/add-car', '/staff/renters', '/staff/reviews', '/staff/old-photos', '/staff/government-forms', '/staff/owner-pipeline', '/staff/checks', '/staff/check-ins', '/staff/maintenance', '/staff/expenses', '/staff/owners']) assert.ok(reach(['fleet']).includes(p), `fleet ${p}`);
  for (const p of ['/staff/expenses', '/staff/renters', '/staff/owner-money', '/staff/deposit-reviews', '/staff/finance', '/staff/payments', '/staff/turo', '/staff/maintenance']) assert.ok(reach(['finance']).includes(p), `finance ${p}`);
  for (const p of ['/staff/calendar', '/staff/cars', '/staff/card-coverage', '/staff/scorecard', '/staff/today', '/staff/my-sales', '/staff/chauffeur', '/staff/game-leads', '/staff/my-owner-leads', '/staff/marketplace']) assert.ok(reach(['sales']).includes(p), `sales ${p}`);
  // the actions that left the menu: buttons on their page
  for (const a of ['/staff/offers/new', '/staff/quotes/new', '/staff/bookings/new']) {
    assert.ok(!hrefs(['cs', 'sales']).includes(a), a);
    assert.ok(actions(['sales']).some((x) => x.href === a), a);
  }
  // Live visitors and Live chat are one Visitors page
  for (const p of ['/staff/live', '/staff/chat']) assert.ok(!hrefs(['cs', 'sales']).includes(p), p);
});

test('REQ-1187: Deposits are a tab of Money, so Money is current on them', async () => {
  const { currentLink } = await import('../admin/current-link.ts');
  assert.equal(currentLink(staffNav(['finance']), '/staff/money', 'tab=countdowns').link?.label, 'Money');
  assert.equal(currentLink(staffNav(['finance']), '/staff/money', 'tab=day').link?.label, 'Money');
});

test('a person sees only the pages of their functions in a section or a group', () => {
  assert.ok(!reach(['fleet']).includes('/staff/owner-forms'));
  // REQ-982: Messages is every staff role's (the database shows each only their own conversations)
  for (const f of ['cs', 'sales', 'fleet', 'finance', 'growth', 'field']) assert.ok(reach([f]).includes('/staff/messages'), f);
  assert.ok(!reach(['cs']).includes('/staff/calendar-sync'));
  assert.ok(reach(['cs', 'fleet']).includes('/staff/calendar-sync'));
  assert.ok(!reach(['finance']).includes('/staff/listings'));
  assert.ok(!reach(['cs']).includes('/staff/marketing'));
  assert.ok(!reach(['cs', 'sales']).includes('/staff/fleet/map'));
});

test('the rows on a page: the section, then the group\'s tabs; Finance\'s money is one page with Admin\'s tabs', () => {
  const at = (fns: string[], path: string, q = '') => placeOf(staffSections(fns), staffHubs(fns), path, q);
  const fin = at(['finance'], '/staff/money', 'tab=day');
  assert.equal(fin.section?.label, 'Finance');
  assert.deepEqual(fin.hub?.hub.tabs.map((t) => t.label), ['To handle', 'Finance', 'By day', 'All payments', 'Refunds', 'Reconciliation', 'Gift cards', 'Partner invoices', 'Kickbacks and repairs', 'Car earnings', 'Field spending', 'Insurance replacements', 'Deposits', 'Deposit reviews', 'Countdowns', 'Turo trips']);
  // REQ-1187: the deposits are tabs of Money
  assert.equal(at(['finance'], '/staff/money', 'tab=countdowns').hub?.tab.label, 'Countdowns');
  assert.equal(at(['finance'], '/staff/money', 'tab=countdowns').section?.current.label, 'Money');
  assert.equal(fin.hub?.tab.label, 'By day');
  assert.deepEqual(at(['finance'], '/staff/owner-money', 'tab=statements').hub?.tab.label, 'Statements');
  // REQ-982: Messages is a page of To do for every office role
  assert.equal(at(['cs'], '/staff/messages').section?.label, 'To do');
  // a fleet person on Find a renter: the Bookings section
  const fl = at(['fleet'], '/staff/renters');
  assert.equal(fl.section?.label, 'Bookings');
  assert.equal(fl.section?.current.label, 'Find a renter');
  // REQ-152: Requests and offers is a group of customer service's section (Chauffeur its tab)
  assert.equal(at(['cs'], '/staff/requests').section?.current.label, 'Requests and offers');
  assert.equal(at(['cs'], '/staff/chauffeur').hub?.tab.label, 'Chauffeur');
  assert.equal(at(['fleet'], '/staff/fleet/map').section?.current.label, 'Field jobs');
  assert.equal(at(['fleet'], '/staff/fleet/map').hub?.tab.label, 'Fleet map');
});

test('R51 (5201): a field manager has My team before Me; an office manager has it as a tab of My numbers (REQ-431)', async () => {
  const { staffNav } = await import('./nav.ts');
  const m = staffNav(['field'], { manager: true });
  const keys = m.map((g) => g.key);
  assert.ok(keys.includes('team') && keys.indexOf('team') === keys.indexOf('me') - 1, keys.join(','));
  assert.deepEqual(m.find((g) => g.key === 'team')!.links.map((l) => l.href), ['/staff/team']);
  assert.ok(!staffNav(['sales'], { manager: true }).some((g) => g.key === 'team'));
  assert.ok(staffHubs(['sales']).find((h) => h.key === 'numbers')!.tabs.some((t) => t.href === '/staff/team' && t.label === 'My team'));
  assert.ok(staffNav(['field'], { manager: true }).some((g) => g.key === 'team'), 'a field manager too');
});

test('REQ-714: Fleet, customer service and Sales open Check-ins and check-outs from Bookings; Finance does not', () => {
  for (const fn of ['fleet', 'cs', 'sales']) assert.ok(reach([fn]).includes('/staff/handovers'), fn);
  assert.ok(!reach(['finance']).includes('/staff/handovers'));
});

// REQ-897 ("buttons under the menu don't work"): every address a menu, tab row, section row or page button points to must be a page
// that exists. A dynamic segment ([id]) matches any value. Pure file check, no server.
const APP = new URL('../../app/', import.meta.url).pathname;
function resolves(path: string): boolean {
  let dir = APP.replace(/\/$/, '');
  for (const seg of path.split('/').filter(Boolean)) {
    const direct = `${dir}/${seg}`;
    if (existsSync(direct)) { dir = direct; continue; }
    const dyn = readdirSync(dir).filter((d) => /^\[[a-z]+\]$/i.test(d)).map((d) => `${dir}/${d}`)[0];
    if (dyn) { dir = dyn; continue; }
    return false;
  }
  return ['page.tsx', 'page.ts', 'route.ts'].some((f) => existsSync(`${dir}/${f}`));
}
const tabs = (t: HubTab[] | undefined) => (t ?? []).map((x) => x.href.split('?')[0]!);

test('every hub tab, section page and action of Admin and staff opens a page', () => {
  const all = [
    ...[...ADMIN_HUBS, ...STAFF_HUBS].flatMap((h) => [...tabs(h.tabs), ...tabs(h.actions)]),
    ...[...ADMIN_SECTIONS, ...STAFF_SECTIONS].flatMap((s) => s.items.filter((i): i is HubTab => typeof i !== 'string').map((i) => i.href.split('?')[0]!)),
    ...tabs(STAFF_ACTIONS),
    ...['cs', 'fleet', 'finance', 'sales', 'growth', 'field'].flatMap((f) => staffNav([f], { manager: true }).flatMap((g) => g.links.map((l) => l.href.split('?')[0]!)))
  ].filter(Boolean);
  const dead = [...new Set(all)].filter((h) => !resolves(h));
  assert.deepEqual(dead, [], `menu addresses with no page: ${dead.join(', ')}`);
});

test('REQ-984: every role reaches its five common tasks in at most two taps from the menu', () => {
  type L = { href: string };
  // one tap: a menu link or a top bar button; two taps: a menu link then a tab or a page in the row on top, or Create then its item
  const taps = (one: L[], two: L[], href: string) => (one.some((l) => l.href === href) ? 1 : two.some((l) => l.href === href) ? 2 : Infinity);
  // what opens on top of a menu link: the tabs of its page group, and the items of the section it stands for
  const under = (links: L[], sections: typeof ADMIN_SECTIONS, hubs: typeof ADMIN_HUBS): L[] => links.flatMap((l) => [
    ...hubs.filter((h) => h.tabs[0]?.href === l.href).flatMap((h) => h.tabs),
    ...sections.map((s) => sectionItems(s, hubs)).filter((items) => items[0]?.href === l.href).flat()]);
  const check = (role: string, one: L[], two: L[], tasks: Record<string, string>) => {
    assert.equal(Object.keys(tasks).length, 5, role);
    for (const [task, href] of Object.entries(tasks)) assert.ok(taps(one, two, href) <= 2, `${role}: ${task} (${href}) is more than two taps away`);
  };

  check('renter', RENTER_MENU, [], { 'Search cars': '/cars', 'My bookings': '/account', Messages: '/account/messages', Documents: '/account/documents', Help: '/account/guide' });
  // REQ-1187: Bookings is a tab of Cars; Earnings and Statements are the one Money page
  check('owner', OWNER_MENU, OWNER_CARS_TABS, { Cars: '/owner/vehicles', Bookings: '/owner/vehicles?tab=bookings', Earnings: '/owner/money', Statements: '/owner/money', Messages: '/owner/messages' });

  const admin = [...GROUPS.flatMap((g) => g.links), ...ADMIN_TOP];
  check('admin', admin, [...under(admin, ADMIN_SECTIONS, ADMIN_HUBS), ...ADMIN_CREATE], {
    'Send an offer': '/admin/offers/new', 'New invoice': '/admin/finance?tab=invoices&new=1', 'Record a payment': '/admin/finance?tab=record', 'Add a rental': '/admin/bookings/new', Messages: '/admin/messages' });

  const STAFF_TASKS: Record<string, Record<string, string>> = {
    cs: { 'Send an offer': '/staff/offers/new', 'Add a rental': '/staff/bookings/new', Requests: '/staff/requests', Bookings: '/staff/bookings', Messages: '/staff/messages' },
    sales: { 'Send an offer': '/staff/offers/new', 'Add a rental': '/staff/bookings/new', Leads: '/staff/sales-leads', 'My sales': '/staff/my-sales', Messages: '/staff/messages' },
    fleet: { 'Field jobs': '/staff/fleet', Map: '/staff/fleet/map', 'Log a receipt': '/staff/expenses', Bookings: '/staff/bookings', Messages: '/staff/messages' },
    finance: { 'New invoice': '/staff/finance?tab=invoices&new=1', 'Record a payment': '/staff/finance?tab=record', 'All payments': '/staff/money?tab=payments', Statements: '/staff/owner-money?tab=statements', Messages: '/staff/messages' },
    growth: { Growth: '/staff/growth', Marketing: '/staff/marketing', 'Cars to buy': '/staff/cars-to-buy', Townhall: '/staff/townhall', Messages: '/staff/messages' },
    field: { Today: '/staff/field', 'My shifts': '/staff/field/shifts', 'My pay': '/staff/field/pay', 'Upload a receipt': '/staff/field?add=money', Messages: '/staff/messages' }
  };
  for (const [fn, tasks] of Object.entries(STAFF_TASKS)) {
    const one = [...staffNav([fn]).flatMap((g) => g.links), ...staffTop(fn, [fn])];
    check(fn, one, [...under(one, staffSections([fn]), staffHubs([fn])), ...staffCreate([fn])], tasks);
  }
});
