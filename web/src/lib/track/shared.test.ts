import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { cleanBeacon, cleanBeat, isBeat, maskLinks, storedPage, storedPath, within } from './shared.ts';
import { cleanLens, createRage, lensSkip, maskText, pinVh, sanitizeCopy, signedInCookie } from '../../features/lens/model.ts';
import { behind, mergeNow, tally, toView } from '../../features/live-map/model.ts';
import { locationLine } from '../../features/tracking/location.ts';
import { pollDue } from '../poll/poll.ts';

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
  // REQ-1245: the page itself stays. The recorder puts a <base> first in every copy; it has no end tag, and taking it out took the whole page
  const page = sanitizeCopy('<!doctype html><html><head><base href="https://carmacars.ca/"><meta charset="utf-8"><title>Cars</title></head><body><h1>Cars to rent</h1><embed src="x"><p>Pick one</p></body></html>');
  assert.match(page, /<title>Cars<\/title><\/head><body><h1>Cars to rent<\/h1><p>Pick one<\/p><\/body><\/html>$/);
  assert.ok(!/<base|<meta|<embed/.test(page));
  assert.equal(sanitizeCopy('<p>a</p><me<base>ta http-equiv="refresh" content="0;url=//e"><p>b</p>'), '<p>a</p><p>b</p>');
  // the numbers of an icon stay, a phone number in any other attribute does not
  assert.equal(sanitizeCopy('<svg><path d="M7 0 0 0 5 9.5C5 14.250 416 555 0199z"></path></svg><b title="416 555 0199">x</b>'), '<svg><path d="M7 0 0 0 5 9.5C5 14.250 416 555 0199z"></path></svg><b title="•••-•••-••••">x</b>');
  assert.equal(sanitizeCopy('<rect x="12.3456789012" height="4.1234567890" data-n="4165550199"></rect>'), '<rect x="12.3456789012" height="4.1234567890" data-n="•••-•••-••••"></rect>');
  // a heat map's tall frame: screen heights become pixels of the visitor's screen, or every click is drawn beside its place
  assert.equal(pinVh('min-height: calc(100svh - 4rem); height: 62.5vh', 800), 'min-height: calc(800px - 4rem); height: 500px');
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
const PUBLIC = /^\/(|about|airport-car-rental|body-shop|buy|cancellation-policy|car-rental|cars|chauffeur|compare|credit-card-rental-coverage|deals|delete-account|delivery|detailing|events|faq|guides|how-it-works|makes|partners\/(body-shops|rental-companies|tow-trucks)|place-data|places|privacy|rent|rent-vs-own|rental-software|services|terms|trackers|turo-problems)(\/|$)/;
test('REQ-1096 no private-link page can be recorded by Lens, and no link token is stored', () => {
  const pages: string[] = [], calls: string[] = [];
  const walk = (dir: URL, at: string) => {
    for (const f of readdirSync(dir, { withFileTypes: true })) {
      if (f.isDirectory()) walk(new URL(`${encodeURIComponent(f.name)}/`, dir), /^[(@]/.test(f.name) ? at : `${at}/${f.name}`);
      else if (/^page\.tsx?$/.test(f.name)) pages.push(at || '/');
      else if (f.name === 'route.ts' && /\[(token|key)\]/.test(at) && !at.startsWith('/files/')) calls.push(at); // /files needs a sign-in: its key is a record's id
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
  // the server's error log keeps these addresses too, alone or quoted in a message or a stack, whatever the token's length
  assert.ok(calls.length >= 12, `${calls.length} private calls`);
  for (const p of [...tokened, ...calls]) for (const token of ['SECRET', 'SECRET'.repeat(80)]) {
    const real = p.replace(/\[(token|key)\]/g, token).replace(/\[+[^\]]*\]+/g, 'x1');
    assert.ok(!storedPage(`${real}?t=${token}`)!.includes('SECRET'), `the token of ${p} is stored`);
    const text = maskLinks(`GET ${real} failed: "https://carmacars.ca${real}?t=${token}"\n    at go (https://carmacars.ca${real}:12:34)`);
    assert.ok(!text.includes('SECRET') && text.endsWith(':12:34)'), text);
  }
  const ids = { sid: '11111111-1111-4111-8111-111111111111', vid: '22222222-2222-4222-8222-222222222222' };
  assert.ok(!JSON.stringify([cleanBeacon({ ...ids, landing: '/pay/SECRET', events: [{ k: 'page_view', path: '/sign/agreement/SECRET?t=SECRET' }] }, null), cleanBeat({ ...ids, beat: 1, path: '/review/SECRET' })]).includes('SECRET'));
  assert.equal(storedPath('/cars/toyota-corolla'), '/cars/toyota-corolla');
  assert.ok(!/SECRET/.test(sanitizeCopy('<p><a title="a > b" class="x" href="https://carmacars.ca/pay/SECRET">Pay</a></p>')));
});

// REQ-1096: the forms, the games, the chat and the error logs keep an address only through storedPage and maskLinks
test('REQ-1096 no private link is stored by an error log, a form, a game or the chat', async () => {
  const kept = 'GET render /pay/[token]: boom at https://carmacars.ca/_next/static/chunks/app/pay/x-1.js:1:2 and /cars/kia?utm_source=x';
  assert.equal(maskLinks(kept), kept);
  assert.equal(storedPage(7), undefined);
  for (const q of ['url=/pay/SECRET', 'path:/pay/SECRET', '[/pay/SECRET]', 'GET:/pay/SECRET', 'carmacars.ca/pay/SECRET', 'http://localhost:3000/pay/SECRET', '/api/m/v1/links/pay/SECRET', '{"path":"/fr/sign/driver/SECRET"}']) assert.ok(!maskLinks(q).includes('SECRET'), q);
  assert.ok(!storedPage('/api/m/v1/links/pay/SECRET')!.includes('SECRET'));
  const { parseSource } = await import('./source.ts');
  assert.equal(parseSource(encodeURIComponent(JSON.stringify({ f: { landing: '/pay/SECRET' } })))!.f.landing, '/pay/private');
  const { redact, stripUrl } = await import('../../features/bug-report/logs.ts');
  assert.equal(stripUrl('/review/0b0e2f6a-1111-4222-8333-944455556666'), '/review/private');
  assert.equal(redact('GET /pay/SECRET failed'), 'GET /pay/private failed');
  const src = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
  for (const [file, uses] of [['instrumentation.ts', ['storedPage(request.path)', 'maskLinks(`${request.method}', 'maskLinks(e.stack)']], ['app/api/client-error/route.ts', ['storedPage(b.path)', 'maskLinks(v)']],
    ['server/capture.ts', ['storedPage(input.page)']], ['server/actions/phone-gate.ts', ['storedPage(input.page)']], ['app/api/games/route.ts', ['storedPage(q.path)']],
    ['app/api/chat/route.ts', ['storedPage(b.page)', 'storedPage(b.greeting_page)']], ['server/request.ts', ['maskLinks(from)']]] as const)
    for (const u of uses) assert.ok(src(file).includes(u), `${file} no longer uses ${u}`);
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
  // REQ-1086 (Dec 25): a player of the last 30 days is not on the website now, one playing at this moment is
  const play = (id: string, online: boolean) => ({ ...raw.pins[0], id, type: 'game', types: ['game'], online, car: null });
  const t = tally(toView({ ...raw, totals: { session: 1, game: 9 }, pins: [play('p', false), play('q', true)] } as never, false), () => true);
  assert.deepEqual([t.byStage.site, t.byStage.played], [2, 8]);
});

// REQ-1059 (Dec 16): the staff Visitors page read the whole live map in one call next to the map's own refresh; three
// reads at once ran past the 8 s limit. The page goes through staffLiveMap: layers apart, one read per person in flight,
// kept CACHE_MS, the last good answer when the database is busy.
test('REQ-1059: the staff Visitors page reads the live map through staffLiveMap only', async () => {
  const page = readFileSync(new URL('../../app/staff/visitors/page.tsx', import.meta.url), 'utf8');
  const lib = readFileSync(new URL('../../server/admin/live-map.ts', import.meta.url), 'utf8');
  assert.match(page, /staffLiveMap\(user\.id/);
  assert.doesNotMatch(page, /read<[^>]*>\('live_map'\)/);
  assert.match(lib, /staffPending\.get\(userId\)/);
});

// REQ-1305: a visitor's step reaches the open map in seconds, through a light read laid over the whole map; nobody is lost or
// doubled by it, no contact detail comes with it, and an answer older than the map changes nothing
test('REQ-1305: who is on the site now, laid over the map', () => {
  const T = '2026-12-24T15:00:00.000Z', later = '2026-12-24T15:00:05.000Z';
  const pin = (id: string, type: string, x = {}) => ({ id, type, types: [type], at: T, detail: 'On /', booking_number: null, renter_id: null, session_id: `s-${id}`, name: null, email: null, phone: null, city: 'Ajax', lat: 43.85, lng: -79.02,
    precision: 'visit', online: true, device: null, from_ad: false, facts: {}, car: null, ...x });
  const v = toView({ at: T, days: 1, cap: 500, live_minutes: 5, kpi: { active_now: 3 }, totals: { session: 2 }, failed: [], fleet: [], pins: [pin('stays', 'session'), pin('left', 'session'), pin('lead', 'request', { name: 'Sam Lee', detail: 'Request sent' })] } as never, false);
  const visit = (id: string, path: string, x = {}) => ({ id, session_id: `s-${id}`, renter_id: null, name: null, at: later, path, city: 'Ajax', lat: 43.85, lng: -79.02, device: 'mobile', pages: 2, seconds: 40, ...x });
  const n = { at: later, mark: '1', now: [visit('stays', '/cars'), visit('new', '/deals', { lat: null, lng: null, city: null })] };
  const m = mergeNow(v, n);
  assert.deepEqual(m.pins.map((p) => [p.id, p.online, p.detail]), [['stays', true, 'On /cars'], ['lead', false, 'Request sent'], ['new', true, 'On /deals']]);
  assert.equal(m.kpi.active_now, 2);
  assert.equal(m.totals.session, 2);
  assert.ok(m.pins.every((p) => p.email === null && p.phone === null));
  assert.equal(mergeNow(m, n), m, 'the same answer again redraws nothing');
  assert.equal(mergeNow(m, { ...n, at: '2026-12-24T14:59:00.000Z', now: [] }), m, 'an older answer changes nothing');
  assert.equal(behind(59_000), null);
  assert.equal(behind(200_000), '3 min');
});
test('REQ-1305: the map asks often while used, slower when nobody touches it; a car last seen moving hours ago is not moving', () => {
  assert.equal(pollDue(10_000, 5_000, 9_000, 5_000, 15_000), true);
  assert.equal(pollDue(200_000, 190_000, 0, 5_000, 15_000), false);
  assert.equal(pollDue(200_000, 185_000, 0, 5_000, 15_000), true);
  const at = Date.parse('2026-12-24T15:00:00.000Z'), car = (min: number) => ({ vehicle_id: 'v', name: 'Car', tracker: true, pos: { lat: 43.7, lng: -79.4, at: new Date(at - min * 60_000).toISOString(), speed: 72, ignition: true, moving: true } });
  assert.equal(locationLine(car(1), at), 'Moving at 72 km/h, seen 1 min ago.');
  assert.equal(locationLine(car(300), at), 'Not reporting now. Last seen 5 h ago, moving at 72 km/h.');
});
