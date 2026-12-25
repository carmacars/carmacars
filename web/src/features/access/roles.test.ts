import { test } from 'node:test';
import assert from 'node:assert/strict';
import { oneStaffRole, ROLE_NAV, accountRoleWords, currentRole, landingRole, mergedNav, rolesFor, worksInPerson, type RoleInfo } from './roles.ts';

// r48 ops: one portal with a role switcher and merged navigation, for a person with more than one role.
const R = (o: Partial<RoleInfo> = {}): RoleInfo => ({ admin: false, va: null, field: false, owner: false, renter: false, investor: false, ...o });

test('every role once, in one order; an Admin never gets the renter role; a single role stays single', () => {
  assert.deepEqual(rolesFor(R({ va: 'sales', va_functions: ['sales'], field: true, functions: ['sales', 'field'] })).map((r) => r.key), ['sales', 'field']);
  assert.deepEqual(rolesFor(R({ va: 'finance', va_functions: ['finance', 'fleet'], owner: true, renter: true })).map((r) => r.key), ['fleet', 'finance', 'owner', 'account']);
  assert.deepEqual(rolesFor(R({ admin: true, owner: true, renter: true })).map((r) => r.key), ['admin', 'owner']);
  assert.deepEqual(rolesFor(R({ owner: true })).map((r) => r.key), ['owner']);
  assert.deepEqual(rolesFor(R()).length, 0);
  // an office function is switched to by the staff portal (its link carries the function), field work and the rest are plain links
  const s = rolesFor(R({ va: 'sales', va_functions: ['sales'], field: true }));
  assert.deepEqual(s.map((r) => [r.href, r.fn ?? null]), [['/staff/switch?fn=sales', 'sales'], ['/staff/field', null]]);
});

test('the role a page is in: by its address, inside the staff portal by the function worked in; field pages are field work', () => {
  const roles = rolesFor(R({ va: 'sales', va_functions: ['sales', 'cs'], field: true, owner: true }));
  assert.equal(currentRole('/staff', 'sales', roles), 'sales');
  assert.equal(currentRole('/staff/requests', 'cs', roles), 'cs');
  assert.equal(currentRole('/staff/field/shifts', 'sales', roles), 'field');
  assert.equal(currentRole('/owner/money', 'sales', roles), 'owner');
  assert.equal(currentRole('/staff', 'finance', roles), 'cs', 'a function not held: the first staff role');
  assert.equal(currentRole('/admin', null, roles), null, 'a role the person does not have is never marked');
  assert.equal(currentRole('/cars', null, roles), null);
});

test('merged navigation: the pages of every other role; an office function\'s pages open in that function', () => {
  const roles = rolesFor(R({ va: 'sales', va_functions: ['sales'], field: true, owner: true }));
  const nav = mergedNav(roles, 'sales');
  assert.deepEqual(nav.map((g) => g.role.key), ['field', 'owner']);
  assert.deepEqual(nav[1]!.links.map((l) => l.href), ['/owner', '/owner/vehicles', '/owner/vehicles?tab=bookings', '/owner/money']);
  const fromOwner = mergedNav(roles, 'owner');
  assert.equal(fromOwner[0]!.links[1]!.href, '/staff/switch?fn=sales&to=%2Fstaff%2Frequests');
  assert.equal(fromOwner[1]!.links[0]!.href, '/staff/field');
  // nothing a role cannot open: every link is under the role's own portal
  for (const [k, links] of Object.entries(ROLE_NAV)) for (const l of links) {
    const root = k === 'admin' ? '/admin' : k === 'field' ? '/staff/field' : k === 'owner' ? '/owner' : k === 'investor' ? '/investor' : k === 'account' ? '/account' : '/staff';
    assert.ok(l.href === root || l.href.startsWith(`${root}/`) || l.href.startsWith(`${root}?`), `${k}: ${l.href}`);
    assert.ok(links.length <= 5, `${k}: a short list`);
  }
});

test('sign-in opens the role used last, never a chooser; with none remembered the first role', () => {
  const two = rolesFor(R({ va: 'finance', va_functions: ['finance'], owner: true }));
  assert.equal(landingRole(two, null), '/staff');
  assert.equal(landingRole(two, 'owner'), '/owner');
  assert.equal(landingRole(two, 'va'), '/staff', 'the cookie of the old chooser (a portal) still works');
  assert.equal(landingRole(two, 'finance'), '/staff/switch?fn=finance');
  assert.equal(landingRole(two, 'admin'), '/staff', 'a role no longer held is ignored');
  assert.equal(landingRole(rolesFor(R({ field: true, owner: true })), null), '/staff/field');
  assert.equal(landingRole(rolesFor(R({ owner: true, renter: true })), 'account'), '/owner', 'renting counts only when there is nothing else');
  assert.equal(landingRole(rolesFor(R({ renter: true })), null), '/account');
  assert.equal(landingRole([], null), '/account');
});

test('REQ-065: VA only for remote assistants, never for in-person staff', () => {
  assert.equal(accountRoleWords(['va'], { staff_type: 'va', functions: ['sales'], sales_work_mode: 'in_person' }), 'Staff');
  assert.equal(accountRoleWords(['va', 'field'], { staff_type: 'va', functions: ['sales', 'field'], sales_work_mode: 'remote' }), 'Staff, Field');
  assert.equal(accountRoleWords(['field'], { staff_type: 'field', functions: ['field'] }), 'Field');
  assert.equal(accountRoleWords(['va', 'owner'], { staff_type: 'va', functions: ['cs'] }), 'VA (remote), Owner');
  assert.equal(accountRoleWords(['admin'], null), 'Admin');
  assert.equal(worksInPerson({ staff_type: 'va', va_function: 'sales', sales_work_mode: 'in_person' }), true);
  assert.equal(worksInPerson({ staff_type: 'va', functions: ['finance'] }), false);
});

// REQ-1240: a person with two staff functions gets one staff role in the switcher and one combined top bar; REQ-1239: field Create has Upload a receipt
test('REQ-1240: field plus sales is one staff role, one top bar, one Create list', async () => {
  const { phoneKeep, staffTop, staffCreate } = await import('../top-bar/links.ts');
  const roles = rolesFor(R({ va: 'sales', va_functions: ['sales'], field: true, owner: true, functions: ['sales', 'field'] }));
  const one = oneStaffRole(roles);
  assert.deepEqual(one.map((r) => r.key), ['sales', 'owner'], 'no second Field work portal beside Sales');
  assert.equal(currentRole('/staff/field/shifts', 'sales', one), 'sales');
  assert.deepEqual(oneStaffRole(rolesFor(R({ va: 'finance', va_functions: ['finance', 'fleet'] }))).map((r) => r.key), ['fleet', 'finance'], 'two office functions stay switchable: they decide which pages open');
  assert.deepEqual(oneStaffRole(rolesFor(R({ field: true, owner: true }))).map((r) => r.key), ['field', 'owner'], 'field alone is unchanged');
  const top = staffTop('sales', ['sales', 'field']).map((l) => l.href);
  assert.deepEqual(top, ['/staff', '/staff/requests', '/staff/field/check-in', '/staff/visitors', '/staff/field', '/staff/my-sales']);
  assert.equal(new Set(top).size, top.length, 'no page twice');
  assert.deepEqual(staffTop(null, ['field']).map((l) => l.href), ['/staff/field', '/staff/field/check-in', '/staff/field/camera', '/staff/field/shifts', '/staff/field/pay']);
  assert.equal(phoneKeep(staffTop(null, ['field'])), 3, 'a phone shows Today, Check-in and Camera');
  assert.equal(phoneKeep(JSON.parse(JSON.stringify(staffTop('sales', ['sales', 'field'])))), 3, 'and Check-in beside an office function');
  const create = staffCreate(['sales', 'field']).map((l) => l.label);
  assert.ok(create.includes('Upload a receipt') && create.includes('Send an offer'));
  assert.equal(staffCreate(['field']).find((l) => l.label === 'Upload a receipt')?.href, '/staff/field?add=money');
  assert.ok(!staffCreate(['sales']).some((l) => l.label === 'Upload a receipt'));
});
