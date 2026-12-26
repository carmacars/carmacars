import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN_HUBS, ADMIN_SECTIONS, STAFF_HUBS, STAFF_SECTIONS, pagesOf, sectionItems, type Hub, type Section } from './hubs.ts';
import { GROUPS } from './nav-groups.ts';
import { staffHubs, staffNav, staffSections } from '../staff/nav.ts';
import { OWNER_MENU } from '../owner/menu.ts';
import { INVESTOR_MENU } from '../investor/menu.ts';
import { RENTER_MENU } from '../portal/menu.ts';

// REQ-152 (Nov 28, the owner: "A lot of the portals are super overbuilt with very redundant pages within them, and it's
// just extremely confusing and hard to find what you're looking for within the portals. Not just in the admin, but across
// staff as well."). The targets, over the nav definitions of every portal (docs/changes/2026-11-29-portal-simplify.md):
// no page listed in two places, no group or row of one, at most about seven top items, every page still reachable.

const OFFICE = ['cs', 'fleet', 'finance', 'sales'];
const ALL = [...OFFICE, 'field'];
// every set of the five functions a person can hold (31)
const COMBOS: string[][] = [];
for (let m = 1; m < 1 << ALL.length; m++) COMBOS.push(ALL.filter((_, i) => m & (1 << i)));

/** Each page of a person's sections with the place that lists it: its page group, or the page itself. */
function places(sections: Section[], hubs: Hub[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const put = (href: string, place: string) => { if (!out.has(href)) out.set(href, new Set()); out.get(href)!.add(place); };
  for (const s of sections) for (const i of sectionItems(s, hubs)) {
    if (i.hub) for (const t of pagesOf(i.hub)) put(t.href, `hub:${i.hub.key}`);
    else put(i.href, `page:${i.href}`);
  }
  return out;
}
const path = (href: string) => href.split('?')[0]!;

test('REQ-152: no page is listed in two places (Admin)', () => {
  const p = places(ADMIN_SECTIONS, ADMIN_HUBS);
  for (const [href, at] of p) assert.equal(at.size, 1, `${href}: ${[...at].join(', ')}`);
  // the menu's own links (Today, Bookings) are not also pages of a section
  const direct = GROUPS.flatMap((g) => g.links).filter((l) => !GROUPS.some((g) => g.links.length === 1 && g.links[0] === l));
  const inSections = new Set([...p.keys()].map(path));
  for (const l of direct) assert.ok(!inSections.has(path(l.href)), `${l.label} ${l.href} is a menu link and a section page`);
  const hrefs = GROUPS.flatMap((g) => g.links.map((l) => l.href));
  assert.equal(hrefs.length, new Set(hrefs).size);
});

test('REQ-152: no page is listed in two places (staff, every set of functions)', () => {
  for (const fns of COMBOS) {
    const p = places(staffSections(fns), staffHubs(fns));
    for (const [href, at] of p) assert.equal(at.size, 1, `${fns.join('+')} ${href}: ${[...at].join(', ')}`);
    const links = staffNav(fns, { manager: true }).flatMap((g) => g.links.map((l) => l.href));
    assert.equal(links.length, new Set(links).size, fns.join('+'));
    // no "More ..." link: a role's group lists its pages
    assert.ok(!staffNav(fns).some((g) => g.links.some((l) => /^More /.test(l.label))), fns.join('+'));
  }
});

test('REQ-152: no page group of one tab, no section row of one item', () => {
  for (const h of [...ADMIN_HUBS, ...STAFF_HUBS]) assert.ok(h.tabs.length >= 2, h.key);
  for (const s of ADMIN_SECTIONS) assert.ok(sectionItems(s, ADMIN_HUBS).length >= 2, s.key);
  for (const fns of COMBOS) for (const s of staffSections(fns)) assert.ok(sectionItems(s, staffHubs(fns)).length >= 2, `${fns.join('+')} ${s.key}`);
});

test('REQ-152: at most seven top items, at most seven links a group, Admin rows at most five', () => {
  assert.ok(GROUPS.length <= 7, `admin ${GROUPS.length}`);
  for (const g of GROUPS) assert.ok(g.links.length <= 7, g.key);
  for (const s of ADMIN_SECTIONS) assert.ok(s.items.length <= 5, s.key);
  for (const fns of COMBOS) {
    const nav = staffNav(fns, { manager: true });
    // a person with one or two functions (every staff member today); three or more add a group each
    if (fns.length <= 2) assert.ok(nav.length <= 7, `${fns.join('+')}: ${nav.length}`);
    for (const g of nav) assert.ok(g.links.length <= 7, `${fns.join('+')} ${g.key}: ${g.links.length}`);
    for (const s of staffSections(fns)) assert.ok(sectionItems(s, staffHubs(fns)).length <= 7, `${fns.join('+')} ${s.key}`);
  }
  for (const m of [OWNER_MENU, INVESTOR_MENU, RENTER_MENU]) {
    assert.ok(m.length <= 7);
    const all = m.flatMap((l) => [l.href, ...(l.also ?? [])]);
    assert.equal(all.length, new Set(all).size, 'a customer portal page under two menu links');
  }
});

test('REQ-152: every Admin page is still reachable from the menu', () => {
  const reach = new Set<string>([...places(ADMIN_SECTIONS, ADMIN_HUBS).keys(), ...GROUPS.flatMap((g) => g.links.flatMap((l) => [l.href, ...(l.also ?? [])]))]);
  for (const h of ADMIN_HUBS) for (const t of pagesOf(h)) assert.ok(reach.has(t.href) || reach.has(path(t.href)), `${h.key} ${t.href}`);
  for (const s of ADMIN_SECTIONS) for (const i of s.items) if (typeof i !== 'string') assert.ok(reach.has(i.href), i.href);
  // the pages this pass moved
  for (const p of ['/admin/marketing/owner-pipeline', '/admin/investors', '/admin/portals', '/admin/demo', '/admin/academy', '/admin/townhall', '/admin/admin-call', '/admin/bug-reports', '/admin/self-healing',
    '/admin/calendar-sync', '/admin/renters?tab=leads', '/admin/sales-leads?tab=team', '/admin/lead-generators', '/admin/call-flags', '/admin/money?tab=deposits', '/admin/deposit-reviews', '/admin/money?tab=countdowns',
    '/admin/insurance-replacements', '/admin/insurers?tab=invoices', '/admin/marketing/recruit']) assert.ok(reach.has(p) || reach.has(path(p)), p);
});

test('REQ-152: every staff page is reachable by every function it names', () => {
  const tabs = [...STAFF_HUBS.flatMap((h) => pagesOf(h)), ...STAFF_SECTIONS.flatMap((s) => s.items.filter((i) => typeof i !== 'string'))];
  for (const t of tabs) {
    for (const fn of (t.fns ?? ALL.join(' ')).split(' ')) {
      // a field page an office holder's own pages already give is left out for them only (staff/nav.ts FIELD_ALONE)
      const reach = new Set([...places(staffSections([fn]), staffHubs([fn])).keys(), ...staffNav([fn]).flatMap((g) => g.links.flatMap((l) => [l.href, ...(l.also ?? [])]))]);
      assert.ok(reach.has(t.href), `${fn} cannot reach ${t.label} ${t.href}`);
    }
  }
});

test('REQ-152: the same structure in Admin and the matching staff portals', () => {
  const tabsOf = (hubs: Hub[], key: string) => hubs.find((h) => h.key === key)!.tabs.map((t) => t.label);
  // every lead in one Leads group in both, the renter leads with them (customer service has them under Customers, REQ-1187)
  for (const hubs of [ADMIN_HUBS, STAFF_HUBS]) assert.ok(tabsOf(hubs, 'leads').includes('All leads') && tabsOf(hubs, 'leads').includes('Renter leads'));
  assert.ok(tabsOf(STAFF_HUBS, 'customers').includes('Renter leads'));
  // Check-in visits with Add old photos; Listings with Calendar sync; Owners with the Owner pipeline (REQ-1187: one Cars group)
  assert.deepEqual(tabsOf(ADMIN_HUBS, 'visits'), ['Check-in visits', 'Add old photos']);
  for (const k of ['Check-in visits', 'Add old photos', 'Calendar sync', 'Owner pipeline']) assert.ok(tabsOf(STAFF_HUBS, 'cars').includes(k), k);
  assert.ok(tabsOf(ADMIN_HUBS, 'listings').includes('Calendar sync'));
  for (const hubs of [ADMIN_HUBS, STAFF_HUBS]) assert.ok(tabsOf(hubs, 'owners').includes('Owner pipeline'));
});

test('REQ-431, REQ-1187: the Admin menu has at most 20 links and each role at most 7 (owner cards Dec 18 2026)', () => {
  const links = GROUPS.flatMap((g) => g.links).length;
  assert.ok(links <= 20, `admin ${links}`);
  for (const fn of OFFICE) {
    for (const manager of [false, true]) {
      const n = staffNav([fn], { manager }).reduce((a, g) => a + g.links.length, 0);
      assert.ok(n <= 7, `${fn}${manager ? ' manager' : ''}: ${n}`);
    }
  }
  assert.ok(staffNav(['field']).reduce((a, g) => a + g.links.length, 0) <= 7);
  // Add a salesperson (6405) stays one tap from Me for every office role, and in Me for field work
  for (const fn of OFFICE) assert.ok(staffHubs([fn]).some((h) => h.tabs.some((t) => t.href === '/staff/team')), fn);
  assert.ok(staffNav(['field']).some((g) => g.links.some((l) => l.href === '/staff/team')));
});

// REQ-443: the "Stuck?" prompt of every portal page links to that page's own guide chapter (features/help/routes.ts)
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { helpFor, helpRow } from '../help/routes.ts';
test('REQ-443: every portal page has its guide chapter, and the chapter exists', () => {
  const app = new URL('../../app/', import.meta.url).pathname;
  const pages = (d: string, base = ''): string[] => readdirSync(d).flatMap((f) => {
    const p = d + f;
    if (statSync(p).isDirectory()) return f === 'api' ? [] : pages(p + '/', `${base}/${f}`);
    return f === 'page.tsx' ? [base.replace(/\/\([^)]+\)/g, '') || '/'] : [];
  });
  const chapters = new Map(['admin', 'va', 'field', 'owner', 'renter', 'investor'].map((p) => [p,
    new Set((JSON.parse(readFileSync(new URL(`../../../../docs/guides/content/${p}.json`, import.meta.url), 'utf8')) as { sections: Array<{ slug: string }> }).sections.map((s) => s.slug))]));
  const all = pages(app);
  assert.ok(all.length > 250, `${all.length} pages`);
  assert.deepEqual(all.filter((r) => !helpRow(r)), [], 'pages with no help entry');
  const portal = all.filter((r) => /^\/(admin|staff|owner|account|investor)(\/|$)/.test(r));
  for (const r of portal) {
    const h = helpRow(r)!;
    if ('off' in h.row) continue;
    for (const e of [h.row, ...Object.values(h.row.tabs ?? {})]) assert.ok(chapters.get(e.portal)?.has(e.guide), `${r}: ${e.portal}/${e.guide}`);
    assert.match(helpFor(r)!.guideHref, /^\/(admin|staff|staff\/field|owner|account|investor)\/guide#/, r);
  }
});
