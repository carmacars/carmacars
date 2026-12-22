import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { cleanBeacon, cleanBeat, isBeat, storedPath, within } from './shared.ts';
import { cleanLens, createRage, lensSkip, maskText, sanitizeCopy, signedInCookie } from '../../features/lens/model.ts';
import { toView } from '../../features/live-map/model.ts';

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
const base = { sid: '6f1c2a5e-1111-4a2b-8c3d-1234567890ab', vid: '6f1c2a5e-2222-4a2b-8c3d-1234567890ab', consent: 'analytics' };

test('0086 events pass with their listed details only', () => {
  const b = cleanBeacon({ ...base, ad: '1', events: [
    { k: 'quote_seen', slug: 'kia', d: { days: 3, total: '320', avail: '1', email: 'x@y.z' } },
    { k: 'help_open', d: { topic: 'deposit', question: 'typed text' } },
    { k: 'contact_click', d: { via: 'call', number: '4165550000' } },
    { k: 'keystroke', d: { key: 'a' } }
  ] }, UA)!;
  assert.equal(b.ad, '1');
  assert.deepEqual(b.events.map((e) => e.k), ['quote_seen', 'help_open', 'contact_click']);
  assert.deepEqual(b.events[0]!.d, { days: '3', total: '320', avail: '1' });
  assert.deepEqual(b.events[1]!.d, { topic: 'deposit' });
  assert.deepEqual(b.events[2]!.d, { via: 'call' });
});

test('dates keep working and no ad flag without one', () => {
  const b = cleanBeacon({ ...base, events: [{ k: 'search', d: { pickup: '2026-11-02', return: '2026-11-05' } }] }, UA)!;
  assert.equal(b.ad, undefined);
  assert.deepEqual(b.events[0]!.d, { pickup: '2026-11-02', return: '2026-11-05' });
});

// 0103: the heartbeat and the last batch of a page
test('a heartbeat carries the ids, the page without its query, and the end', () => {
  assert.equal(isBeat({ ...base, beat: 1 }), true);
  assert.equal(isBeat({ ...base, events: [] }), false);
  assert.deepEqual(cleanBeat({ ...base, beat: 1, path: '/cars/kia?from=2026-11-02', consent: 'analytics', extra: 'x' }), { sid: base.sid, vid: base.vid, path: '/cars/kia' });
  assert.deepEqual(cleanBeat({ ...base, beat: '1', end: '1' }), { sid: base.sid, vid: base.vid, end: '1' });
  assert.equal(cleanBeat({ ...base, beat: 1, path: 'https://elsewhere.example/x' })!.path, undefined);
  assert.equal(cleanBeat({ beat: 1, sid: 'nope', vid: base.vid }), null);
  assert.equal(cleanBeat({ ...base }), null);
});

test('the last batch of a page is marked to end the session', () => {
  assert.equal(cleanBeacon({ ...base, end: '1', events: [{ k: 'page_leave', path: '/', ms: 5000 }] }, UA)!.end, '1');
  assert.equal(cleanBeacon({ ...base, events: [] }, UA)!.end, undefined);
});

test('the beacon waits for the database only so long, and never fails because of it', async () => {
  assert.equal(await within(Promise.resolve('ok'), 50), 'ok');
  assert.equal(await within(new Promise((r) => setTimeout(() => r('late'), 200)), 20), undefined);
  assert.equal(await within(Promise.reject(new Error('down')), 50), undefined);
});

test('r50 hotfix 2: the app shell\'s beacon carries app "1" (monthly active users of the app); nothing else sets it', () => {
  const sid = '11111111-1111-4111-8111-111111111111', vid = '22222222-2222-4222-8222-222222222222';
  assert.equal(cleanBeacon({ sid, vid, app: '1', events: [] }, null)!.app, '1');
  for (const v of [true, 1, 'yes', undefined]) assert.equal(cleanBeacon({ sid, vid, app: v, events: [] }, null)!.app, undefined, String(v));
});

test('REQ-1096 Lens never records personal pages and masks personal text', () => {
  assert.equal(lensSkip('/admin/bookings'), true);
  assert.equal(lensSkip('/fr/account/payments'), true);
  assert.equal(lensSkip('/sign/abc'), true);
  assert.equal(lensSkip('/cars/toyota-corolla'), false);
  assert.equal(lensSkip('/'), false);
  const m = maskText('Write a@b.com or call 416-555-0199, card 4111 1111 1111 1111');
  assert.ok(!/a@b\.com|555|4111/.test(m));
});

test('REQ-1096 Lens rage click is three fast clicks close together', () => {
  const r = createRage();
  assert.equal(r.hit(10, 10, 0), false);
  assert.equal(r.hit(12, 11, 300), false);
  assert.equal(r.hit(11, 12, 600), true);
  const far = createRage();
  far.hit(0, 0, 0); far.hit(300, 0, 100);
  assert.equal(far.hit(600, 0, 200), false);
});

test('REQ-1096 Lens copy is a picture: no script, no event attributes, and a bad batch is refused', () => {
  const out = sanitizeCopy('<p onclick="x()">Hi</p><script>alert(1)</script><a href="javascript:alert(1)">go</a><iframe src="//e"></iframe>');
  assert.ok(!/<script|onclick|javascript:|<iframe/i.test(out));
  assert.equal(cleanLens({ sid: 'nope' }), null);
  assert.equal(cleanLens(null), null);
});

test('REQ-1096 Lens never records booking flows, portals or a signed-in person\'s page copy', () => {
  for (const p of ['/admin', '/staff/leads', '/owner/cars', '/renter/bookings', '/investor', '/sign-in', '/checkout', '/book/abc', '/fr/book/abc', '/pay/x', '/account']) assert.equal(lensSkip(p), true, p);
  assert.equal(signedInCookie('a=1; sb-abcdef-auth-token=base64-xyz'), true);
  assert.equal(signedInCookie('sb-abcdef-auth-token.0=aa; x=2'), true);
  assert.equal(signedInCookie('cc_cookie_choice=analytics; theme=dark'), false);
});


// REQ-1096: a page opened by a private link is never recorded, and its token is never stored. Read from the app's own routes, so a
// new page fails here until it is skipped (lensSkip) or named public.
const PUBLIC = /^\/(|about|airport-car-rental|body-shop|buy|cancellation-policy|car-rental|cars|chauffeur|compare|credit-card-rental-coverage|deals|delivery|detailing|events|faq|guides|how-it-works|makes|partners\/(body-shops|rental-companies|tow-trucks)|place-data|places|privacy|rent|rent-vs-own|rental-software|services|terms|trackers|turo-problems)(\/|$)/;
test('REQ-1096 no private-link page can be recorded by Lens, and no link token is stored', () => {
  const pages: string[] = [];
  const walk = (dir: URL, at: string) => {
    for (const f of readdirSync(dir, { withFileTypes: true })) {
      if (f.isDirectory()) walk(new URL(`${encodeURIComponent(f.name)}/`, dir), /^[(@]/.test(f.name) ? at : `${at}/${f.name}`);
      else if (/^page\.tsx?$/.test(f.name)) pages.push(at || '/');
    }
  };
  walk(new URL('../../app/', import.meta.url), '');
  const tokened = pages.filter((p) => /\[(token|key)\]/.test(p));
  assert.ok(pages.length > 300 && tokened.length >= 14, `${pages.length} pages, ${tokened.length} private`);
  for (const p of pages) {
    const real = p.replace('[lang]', 'fr').replace(/\[(token|key)\]/g, 'SECRET').replace(/\[+[^\]]*\]+/g, 'x1');
    if (/SECRET/.test(real)) {
      for (const q of [real, `/fr${real}`]) { assert.equal(lensSkip(q), true, `Lens records ${q}`); assert.ok(!storedPath(q)!.includes('SECRET'), `the token of ${q} is stored`); }
    } else if (!lensSkip(real)) assert.ok(PUBLIC.test(real.replace(/^\/fr(?=\/|$)/, '') || '/'), `${p} is recorded by Lens: skip it in lens/model.ts, or name it public here`);
  }
  const ids = { sid: '11111111-1111-4111-8111-111111111111', vid: '22222222-2222-4222-8222-222222222222' };
  assert.ok(!JSON.stringify([cleanBeacon({ ...ids, landing: '/pay/SECRET', events: [{ k: 'page_view', path: '/sign/agreement/SECRET?t=SECRET' }] }, null), cleanBeat({ ...ids, beat: 1, path: '/review/SECRET' })]).includes('SECRET'));
  assert.equal(storedPath('/cars/toyota-corolla'), '/cars/toyota-corolla');
  assert.ok(!/SECRET/.test(sanitizeCopy('<p><a title="a > b" class="x" href="https://carmacars.ca/pay/SECRET">Pay</a></p>')));
});

// REQ-1090: a person on rent sits where the rented car is (its tracker), else where the visit or home city puts them
test('an on-rent pin takes the tracker position of its car', () => {
  const raw = { at: '', days: 1, cap: 500, live_minutes: 5, kpi: {}, totals: {}, failed: [],
    fleet: [{ vehicle_id: 'v1', code: null, name: 'Car', lat: 43.7, lng: -79.4, heading: null, speed: null, status: 'on_rent', updated_at: '', photo: null }],
    pins: [{ id: 'a', type: 'on_rent', types: ['on_rent'], at: '', detail: null, booking_number: null, renter_id: null, session_id: null, name: 'Sam Lee', email: null, phone: null,
      city: 'Ajax', lat: 43.85, lng: -79.02, precision: 'home_city', online: false, device: null, from_ad: false, facts: {}, car: { id: 'v1', code: null, name: 'Car', daily_cents: null, photo: null, how: 'on_rent' } }] };
  const v = toView(raw as never, false);
  assert.equal(v.pins[0]?.lat, 43.7);
  assert.equal(v.pins[0]?.lng, -79.4);
  assert.equal(v.pins[0]?.precision, 'tracker');
});

// REQ-1059 (Dec 16): the staff Visitors page read the whole live map in one call next to the map's own refresh; three
// reads at once ran past the 8 s limit. The page goes through staffLiveMap: layers apart, one read per person in flight,
// kept CACHE_MS, the last good answer when the database is busy.
test('REQ-1059: the staff Visitors page reads the live map through staffLiveMap only', async () => {
  const { readFileSync } = await import('node:fs');
  const page = readFileSync(new URL('../../app/staff/visitors/page.tsx', import.meta.url), 'utf8');
  const lib = readFileSync(new URL('../../server/admin/live-map.ts', import.meta.url), 'utf8');
  assert.match(page, /staffLiveMap\(user\.id/);
  assert.doesNotMatch(page, /read<[^>]*>\('live_map'\)/);
  assert.match(lib, /staffPending\.get\(userId\)/);
});
