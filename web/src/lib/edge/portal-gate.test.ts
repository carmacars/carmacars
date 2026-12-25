import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kioskHold, portalPathHeader, portalSignIn } from './portal-gate.ts';
import { linkAct, quiet, resume } from '../../features/kiosk/rules.ts';
import { sentStep, startedHref } from '../../features/kiosk/board.ts';

const h = (o: Record<string, string> = {}) => ({ get: (n: string) => o[n.toLowerCase()] ?? null });

test('a staff portal page with no session is sent to sign in at the edge (a real 307, not a streamed redirect)', () => {
  assert.equal(portalSignIn('GET', 'https://carmacars.ca/admin/bookings?tab=all', h()), '/sign-in?next=%2Fadmin%2Fbookings%3Ftab%3Dall');
  assert.equal(portalSignIn('HEAD', 'https://carmacars.ca/staff', h()), '/sign-in?next=%2Fstaff');
});

test('a session, a client navigation, a write or another path keeps the app', () => {
  assert.equal(portalSignIn('GET', 'https://carmacars.ca/admin', h({ cookie: 'sb-abc123-auth-token=x' })), null);
  assert.equal(portalSignIn('GET', 'https://carmacars.ca/admin', h({ rsc: '1' })), null);
  assert.equal(portalSignIn('POST', 'https://carmacars.ca/admin', h()), null);
  assert.equal(portalSignIn('GET', 'https://carmacars.ca/staff-restore', h()), null);
  assert.equal(portalSignIn('GET', 'https://carmacars.ca/owner/sign?key=1', h()), null);
  assert.equal(portalSignIn('GET', 'https://carmacars.ca/cars/x', h()), null);
});

test('the local stack session keeps the app too (CI signs in with it)', () => {
  assert.equal(portalSignIn('GET', 'http://localhost:3000/admin/owners', h({ cookie: 'cc_vid=1; cc-local-session=eyJ' })), null);
  assert.equal(portalSignIn('GET', 'http://localhost:3000/admin/owners', h({ cookie: 'cc-local-in=1' })), '/sign-in?next=%2Fadmin%2Fowners');
});

test('the path header goes with portal pages only', () => {
  assert.equal(portalPathHeader('/admin/owners'), '/admin/owners');
  assert.equal(portalPathHeader('/staff'), '/staff');
  assert.equal(portalPathHeader('/owner'), '/owner');
  assert.equal(portalPathHeader('/investor/statements/x'), '/investor/statements/x');
  assert.equal(portalPathHeader('/investors'), null);
  assert.equal(portalPathHeader('/staff/payments', '?month=2026-10'), '/staff/payments?month=2026-10');
  assert.equal(portalPathHeader('/staff-restore'), null);
  assert.equal(portalPathHeader('/cars/x'), null);
});

// REQ-1306: a device handed to a customer shows only the customer tablet, whatever address is typed
test('customer tablet mode holds every page but its own and the staff sign-in', () => {
  const on = h({ cookie: 'cc_geo=CA-ON; cc-kiosk=abc.def' });
  for (const p of ['/', '/admin', '/staff/bookings/1?tab=x', '/account', '/cars/x', '/my-request', '/pay/t', '/signs', '/kiosks']) assert.equal(kioskHold('GET', `https://carmacars.ca${p}`, on), '/kiosk', p);
  // a session on the device changes nothing
  assert.equal(kioskHold('GET', 'https://carmacars.ca/admin', h({ cookie: 'cc-kiosk=abc.def; sb-abc123-auth-token=x' })), '/kiosk');
  for (const p of ['/kiosk', '/sign-in?next=/kiosk', '/two-step', '/api/capture', '/_next/static/a.js', '/icons/icon-192.png', '/kiosk/manifest.webmanifest']) assert.equal(kioskHold('GET', `https://carmacars.ca${p}`, on), null, p);
  // a provider sign-in still remembered on the tablet must not let a customer in as that staff member
  assert.equal(kioskHold('GET', 'https://carmacars.ca/auth/oauth?provider=google', on), '/kiosk');
  // an API address typed in the address bar, while a staff member's sign-in is still on the tablet
  assert.equal(kioskHold('GET', 'https://carmacars.ca/api/staff/car-index', h({ cookie: 'cc-kiosk=abc.def; sb-abc123-auth-token=x', 'sec-fetch-dest': 'document' })), '/kiosk');
  assert.equal(kioskHold('GET', 'https://carmacars.ca/api/build', h({ cookie: 'cc-kiosk=abc.def', 'sec-fetch-dest': 'empty' })), null);
  assert.equal(kioskHold('POST', 'https://carmacars.ca/kiosk', on), null);
  assert.equal(kioskHold('GET', 'https://carmacars.ca/admin', h({ cookie: 'cc-kiosk=; other-cc-kiosk=1' })), null);
  assert.equal(kioskHold('GET', 'https://carmacars.ca/admin', h()), null);
});

test('the customer tablet: no link leaves it, a quiet screen clears, and only the same customer goes on after a reload', () => {
  const here = 'https://carmacars.ca/kiosk';
  assert.deepEqual(linkAct('/cars/x3-2022?from=2027-01-05&to=2027-01-07&utm=1', here), { do: 'pick', slug: 'x3-2022', query: 'from=2027-01-05&to=2027-01-07' });
  assert.deepEqual(linkAct('/terms', here), { do: 'read', path: '/terms' });
  assert.deepEqual(linkAct('#trip', here), { do: 'stay' });
  for (const a of ['/', '/admin', '/account', 'tel:+14165550100', 'mailto:a@b.ca', 'https://wa.me/1', 'https://example.com/cars/x', 'javascript:1', '/book/sent/1']) assert.deepEqual(linkAct(a, here), { do: 'nothing' }, a);

  assert.equal(quiet('welcome', 1e9), null);
  assert.equal(quiet('form', 119_999), null);
  assert.equal(quiet('form', 120_000), 30);
  assert.equal(quiet('cars', 150_000), 0);
  assert.equal(quiet('sent', 59_999), null);
  assert.equal(quiet('sent', 60_000), 0);

  const k = { screen: 'form' as const, vid: 'v', slug: 'x', query: '', at: 1_000_000 };
  assert.equal(resume(k, k.at + 60_000, false), k);
  assert.equal(resume(k, k.at + 150_000, false), null);
  assert.equal(resume(k, k.at - 1, false), null, 'a clock set back is not trusted');
  assert.equal(resume(k, k.at + 9e6, true), k, 'a request waiting for the connection is kept');
  assert.equal(resume({ ...k, screen: 'sent' }, k.at, true), null);
});

test('In person: one next step a request, and an unfinished one opens the offer filled in', () => {
  assert.equal(sentStep('/staff', { number: 'R 1', status: 'requested' }).href, '/staff/bookings/R%201?tab=review');
  assert.equal(sentStep('/admin', { number: 'R1', status: 'pending_payment' }).href, '/admin/bookings/R1/sign-now');
  assert.equal(sentStep('/admin', { number: 'R1', status: 'pending_payment', signed: true }).href, '/admin/bookings/R1?tab=money');
  // only the customer accepts an offer (REQ-128): nothing here says accept
  assert.equal(sentStep('/admin', { number: 'R1', status: 'offered' }).label, 'Open');
  assert.equal(startedHref('/staff', { id: 'd', at: '', car_id: 'c', from: '2027-01-05T10:00', to: '2027-01-07T10:00', lead: 'l' }), '/staff/offers/new?lead=l&car=c&from=2027-01-05T10%3A00&to=2027-01-07T10%3A00');
  assert.equal(startedHref('/staff', { id: 'd', at: '', from: '2027-01-05T10:00' }), '/staff/offers/new');
});
