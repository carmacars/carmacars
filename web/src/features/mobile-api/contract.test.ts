import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROUTES, ROUTE_IDS, bearerOf, compareVersions, matchRoute, routePath, type RouteDef } from './contract.ts';
import { oldSkin } from './screen.ts';
import { screenStyle } from './screen-style.ts';
import { parse } from './shape.ts';
import { bigPic, onePic } from '../../lib/car-pic.ts';
import { doorOf } from './portal-door.ts';
import { answerOf, answerOfError } from './respond.ts';

const def = (id: (typeof ROUTE_IDS)[number]) => ROUTES[id] as RouteDef<unknown>;
const seg = (p: string) => p.split('/').filter(Boolean);

test('every route is found by its own method and path, and by no other method', () => {
  for (const id of ROUTE_IDS) {
    const d = def(id);
    const path = d.path.replace(/:([a-z]+)/g, 'x1');
    assert.equal(matchRoute(d.method, seg(path))?.id, id, id);
    const other = d.method === 'GET' ? 'DELETE' : 'GET';
    assert.notEqual(matchRoute(other, seg(path))?.id, id, `${id} by ${other}`);
  }
});

test('no two routes share a method and a path', () => {
  const seen = new Set<string>();
  for (const id of ROUTE_IDS) { const k = `${def(id).method} ${def(id).path.replace(/:[a-z]+/g, ':')}`; assert.ok(!seen.has(k), k); seen.add(k); }
});

test('only the listed routes work without a session: the public catalogue, the public pages and contact form (REQ-844, the bot check guards it), and the ways to sign in', () => {
  const open = ROUTE_IDS.filter((id) => def(id).auth === 'public').sort();
  // REQ-844 slice 4: apply.* is the list-your-car application (the same public actions as /list-your-car/apply);
  // vin.read is the site's public /api/vin/read (its daily gate counts visitors); investor.file opens a five minute signed link that investor.fileLink makes for a signed-in investor
  // REQ-844: the public pages by path and their forms (the bot check guards each, as on the site), the cars list, car page
  // and request form checks (book.check writes nothing), the phone number box (book.gate: the database limits the texts
  // per number, network address and day, as for the website's box), the sign-up and password pages (the bot check guards the sign-up
  // and the reset; an email link's token is the key), and the personal links of an email or text (a candidate's, a
  // signer's, a reviewer's, a gift card's, a meeting's: the link's own token is the key, exactly as on the site)
  // link.partnerInvite*: a partner rental company's invite link (REQ-989): its 64-character token is the key, registering passes the bot check
  // kiosk.draft and kiosk.submit (REQ-1306): the customer tablet a staff member started; its signed token is the key
  // link.partner*: a referral partner's own page has no sign-in; the id and key in its link are the key, checked by loadPortal as on the site
  assert.deepEqual(open, [
    'apply.calc', 'apply.landing', 'apply.methods', 'apply.models', 'apply.start', 'apply.submit', 'apply.vin', 'auth.confirmAgain', 'auth.link',
    'auth.passkeyOptions', 'auth.passkeyVerify', 'auth.password', 'auth.phoneStart', 'auth.phoneVerify', 'auth.refresh', 'auth.reset', 'auth.signIn',
    'auth.signUp', 'auth.status', 'book.addons', 'book.address', 'book.car', 'book.cardCheck', 'book.cards', 'book.check', 'book.coverQuote',
    'book.fleet', 'book.game', 'book.gate', 'book.photos', 'book.quote', 'book.referrers', 'book.sent', 'book.types', 'book.wizard', 'car', 'car.quote',
    'careers.book', 'careers.booking', 'careers.call', 'careers.cancel', 'careers.confirm', 'careers.interview', 'careers.interviewRenew',
    'careers.salesOffer', 'careers.salesYes', 'cars', 'cars.available', 'config', 'contact.send', 'content', 'content.deal', 'content.path',
    'investor.file', 'kiosk.draft', 'kiosk.submit', 'link.driver', 'link.driverCheck', 'link.driverLicence', 'link.driverPhoto', 'link.driverSign', 'link.esign', 'link.giftCard', 'link.invoice', 'link.meet',
    'link.meetAct', 'link.owner', 'link.ownerSign', 'link.partner', 'link.partnerBank', 'link.partnerContact', 'link.partnerInvite', 'link.partnerInviteClaim', 'link.partnerNotify', 'link.pay', 'link.pdfSign', 'link.pdfSignSign', 'link.returned',
    'link.returnedDash', 'link.returnedPhoto', 'link.returnedSend', 'link.returnedTicket', 'link.review', 'link.reviewAct', 'link.unsubscribe', 'link.unsubscribeDo', 'link.version',
    'link.versionSign', 'pages.ownerApply', 'pages.vinLookup', 'pages.vinModels', 'pagesb.form', 'pagesb.giftPrice', 'site', 'verify.sha',
    'vin.read']);
  for (const id of ROUTE_IDS) if (/^(me|trip|trips|field|sales|owner|notices|request|upload)\b/.test(id)) assert.equal(def(id).auth, 'user', id);
});

test('a write always has a shape or takes nothing; a read never takes a body', () => {
  for (const id of ROUTE_IDS) { const d = def(id); if (d.method === 'GET') assert.equal(d.body, undefined, id); }
});

test('path parameters are filled in and read back; an unknown path is not a route', () => {
  assert.equal(routePath('trip.message', { number: 'CC-1042' }), '/trips/CC-1042/messages');
  assert.deepEqual(matchRoute('POST', ['trips', 'CC-1042', 'messages']), { id: 'trip.message', params: { number: 'CC-1042' } });
  assert.deepEqual(matchRoute('get', ['trips', 'CC-1042']), { id: 'trip', params: { number: 'CC-1042' } });
  assert.equal(matchRoute('GET', ['trips', 'CC-1042', 'messages', 'x']), null);
  assert.equal(matchRoute('GET', ['admin']), null);
  assert.equal(matchRoute('GET', ['trips', 'x'.repeat(201)]), null);
  assert.throws(() => routePath('trip', {}));
  assert.equal(routePath('car', { slug: 'a b' }), '/cars/a%20b');
});

test('the bearer token: read from the header, never from anything else', () => {
  const t = 'a'.repeat(30) + '.' + 'b'.repeat(30) + '.' + 'c_-'.repeat(10);
  assert.equal(bearerOf(`Bearer ${t}`), t);
  assert.equal(bearerOf(`bearer ${t}`), t);
  assert.equal(bearerOf('Bearer short'), null);
  assert.equal(bearerOf(`Basic ${t}`), null);
  assert.equal(bearerOf(`Bearer ${t} extra`), null);
  assert.equal(bearerOf(null), null);
});

test('request shapes: the cleaned fields, unknown fields dropped, the first wrong field named', () => {
  const signIn = def('auth.signIn').body!;
  assert.deepEqual(parse(signIn, { email: ' rita@example.test ', password: ' keep spaces ', admin: true }), { ok: true, data: { email: 'rita@example.test', password: ' keep spaces ' } });
  assert.deepEqual(parse(signIn, { email: 'rita@example.test' }), { ok: false, field: 'password', message: 'Your password is missing.' });
  assert.equal(parse(signIn, 'x').ok, false);
  assert.equal(parse(signIn, null).ok, false);
  const act = def('field.act').body!;
  assert.equal(parse(act, { action: 'complete_handover', p: { job: 'j1' } }).ok, true);
  // a step the app does not take (the licence review, the staff tools) is refused before the server action is reached
  assert.deepEqual(parse(act, { action: 'licence_approve_all', p: {} }), { ok: false, field: 'action', message: 'Check action.' });
  assert.equal(parse(act, { action: 'start', p: [] }).ok, false);
  const lead = def('sales.leadAct').body!;
  assert.equal(parse(lead, { action: 'lead_claim', p: { id: 'x' } }).ok, true);
  for (const admins of ['lead_reassign', 'sales_lead_settings_save', 'lead_phone_unlock', 'leads_bulk_assign']) assert.equal(parse(lead, { action: admins, p: {} }).ok, false, admins);
  const offer = def('sales.offer').body!;
  for (const money of ['record_booking_payment', 'deposit_return_offline', 'booking_fees_change']) assert.equal(parse(offer, { action: money, p: {} }).ok, false, money);
  const push = def('me.pushOn').body!;
  assert.equal(parse(push, { token: 'f'.repeat(60), platform: 'ios' }).ok, true);
  assert.equal(parse(push, { token: 'f'.repeat(60), platform: 'web' }).ok, false);
  const sign = def('trip.sign').body!;
  assert.equal(parse(sign, { consents: ['a'], sha: 'not-a-hash' }).ok, false);
  assert.equal(parse(sign, { consents: ['a'], sha: 'ab'.repeat(32), typedName: 'Rita Renter' }).ok, true);
  const upload = def('trip.upload').body!;
  assert.equal(parse(upload, { kind: 'selfie', contentType: 'image/jpeg', size: 400_000 }).ok, true);
  assert.equal(parse(upload, { kind: 'passport', contentType: 'image/jpeg', size: 1 }).ok, false);
  assert.equal(parse(upload, { kind: 'selfie', contentType: 'image/svg+xml', size: 1 }).ok, false);
  // REQ-1047: the app saves the licence photo with later (no read on the request), then asks upload.check for the read
  const confirm = parse(def('upload.confirm').body!, { ticket: 'x'.repeat(20), later: true });
  assert.equal(confirm.ok && (confirm.data as { later?: boolean }).later, true);
  assert.equal(parse(def('upload.confirm').body!, { ticket: 'x'.repeat(20), later: 'yes' }).ok, false);
  assert.equal(def('upload.check').method, 'POST');
  assert.equal(def('upload.check').auth, 'user');
  assert.equal(parse(def('upload.check').body!, {}).ok, false);
  assert.equal(parse(def('auth.passkeyVerify').body!, { challenge_id: 'nope', credential: {} }).ok, false);
});

test('a large free-form part is refused by size', () => {
  const r = parse(def('request.submit').body!, { data: { notes: 'x'.repeat(70_000) }, requestKey: 'abcdefgh-1234' });
  assert.deepEqual(r, { ok: false, field: 'data', message: 'data is too large.' });
});

test('answers: the envelope as it is, a refusal with its status, a plain value wrapped', () => {
  assert.deepEqual(answerOf({ ok: true, data: { a: 1 } }), { status: 200, body: { ok: true, data: { a: 1 } } });
  // a signature's key or a photo's path beside `ok` reaches the phone (REQ-1438: no signature of a handover was kept)
  assert.deepEqual(answerOf({ ok: true, key: 'k/1.png' }).body, { ok: true, data: null, key: 'k/1.png' });
  assert.deepEqual(answerOf([1, 2]), { status: 200, body: { ok: true, data: [1, 2] } });
  assert.deepEqual(answerOf(undefined), { status: 200, body: { ok: true, data: null } });
  assert.deepEqual(answerOf({ ok: false, code: 'auth', message: 'Sign in first.' }), { status: 401, body: { ok: false, code: 'auth', message: 'Sign in first.' } });
  assert.equal(answerOf({ ok: false, code: 'invalid', message: 'x', fieldErrors: { a: 'b' } }).status, 400);
  assert.equal(answerOf({ ok: false, code: 'not_found', message: 'x', status: 404 }).status, 404);
  assert.equal(answerOf({ ok: false, code: 'rate_limited', message: 'x' }).status, 429);
  // REQ-1370: a website route that failed or was busy is tried again by the app's photo queue; its refusal is not
  assert.deepEqual([500, 429, 401, 403, undefined].map((status) => { const b = answerOf({ ok: false, message: 'x', status }).body; return b.ok ? '' : b.code; }), ['busy', 'busy', 'auth', 'refused', 'refused']);
  assert.equal(answerOf({ ok: false, message: '' }).body.ok, false);
});

test('errors: a redirect after a step is a success with where the site goes next; sign-in and not found are refusals', () => {
  const redirect = (to: string) => Object.assign(new Error('NEXT_REDIRECT'), { digest: `NEXT_REDIRECT;push;${to};307;` });
  assert.deepEqual(answerOfError(redirect('/account/bookings/CC-1/checkout?signed=1#pay')).body, { ok: true, data: null, next: '/account/bookings/CC-1/checkout?signed=1#pay' });
  assert.equal(answerOfError(redirect('/sign-in?next=%2Faccount')).status, 401);
  assert.equal(answerOfError(redirect('/two-step?next=/staff')).body.ok, false);
  assert.deepEqual(answerOfError(redirect('https://evil.example.test/')).body, { ok: true, data: null });
  assert.equal(answerOfError(Object.assign(new Error('x'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;404' })).status, 404);
  const db = (message: string, code?: string) => Object.assign(new Error(message), { name: 'DbError', code });
  assert.deepEqual(answerOfError(db('Only field staff may do this.', '42501')), { status: 403, body: { ok: false, code: 'forbidden', message: 'Only field staff may do this.' } });
  assert.equal(answerOfError(db('Two-step sign-in is required.', 'two_step')).body.ok, false);
  assert.equal(answerOfError(db('Booking not found', 'P0002')).status, 404);
  assert.equal(answerOfError(db('This offer was updated.')).status, 400);
  const boom = answerOfError(new TypeError('cannot read x of undefined'));
  assert.equal(boom.status, 500); assert.equal(boom.unexpected, true);
  assert.equal((boom.body as { message: string }).message.includes('undefined'), false);
});

test('app versions compare by number, not by text', () => {
  assert.ok(compareVersions('1.9.0', '1.10.0') < 0);
  assert.ok(compareVersions('2.0.0', '1.99.99') > 0);
  assert.equal(compareVersions('1.0', '1.0.0'), 0);
});

// REQ-1123 privacy: a widget sits on a lock screen; its cards carry a booking number, a car and a time, never a person
test('REQ-1123: the glance cards name no person and the Live Activity covers only the next day', async () => {
  const { glanceForApp, glanceView } = await import('../glance/model.ts');
  const now = '2026-12-12T15:00:00.000Z';
  const v = glanceView({ now, roles: { admin: true, staff: false, owner: true, renter: true }, need: 7,
    handovers: [{ booking_number: 'CC-1', kind: 'return', at: '2026-12-12T14:00:00.000Z', vehicle: 'Honda Civic', late: true },
      { booking_number: 'CC-2', kind: 'pickup', at: '2026-12-12T18:00:00.000Z', vehicle: 'Kia Soul', late: false }],
    trip: { number: 'CC-3', car: 'Tesla Model 3', label: 'Return by 5:00 PM', until: '2026-12-12T22:00:00.000Z' }, earned: { cents: 124_000, final: false } });
  assert.deepEqual(v.cards.map((c) => c.who), ['admin', 'staff', 'renter', 'owner']);
  assert.equal(v.cards[0]!.big, '7');
  assert.equal(v.cards[1]!.lines[0], '1 late');
  assert.ok(v.cards[1]!.lines.some((l) => l.includes('Check-in CC-2 Kia Soul')));
  assert.equal(v.cards[3]!.big, '$1,240');
  // the owner Dec 24, the black box on the Lock Screen: an Admin's phone gets a card only for a late return or a handover within the hour
  // (REQ-1364), and no phone does whose app cannot draw one
  assert.deepEqual([v.trip, v.work?.title], [null, 'Late back CC-1']);
  const renter = glanceView({ now, roles: { admin: false, staff: true, owner: false, renter: true }, need: null, earned: null,
    handovers: [{ booking_number: 'CC-2', kind: 'pickup', at: '2026-12-12T18:00:00.000Z', vehicle: 'Kia Soul', late: false }],
    trip: { number: 'CC-3', car: 'Tesla Model 3', label: 'Return by 5:00 PM', until: '2026-12-12T22:00:00.000Z' } });
  assert.deepEqual([renter.trip?.number, renter.work?.title], ['CC-3', 'Check-in CC-2']);
  for (const app of ['1.0.35 ios', '1.0.31 ios', '1.0.9 ios', '0.9.40 ios']) assert.deepEqual([glanceForApp(renter, app).trip, glanceForApp(renter, app).work], [null, null], app);
  for (const app of ['1.0.36 ios', '1.1.0 ios', '2.0.0 ios', null]) assert.equal(glanceForApp(renter, app).trip?.number, 'CC-3', String(app));
  const boss = glanceView({ now, roles: { admin: true, staff: false, owner: false, renter: false }, need: 1, trip: null, earned: null,
    handovers: [{ booking_number: 'CC-1', kind: 'return', at: '2026-12-12T14:00:00.000Z', vehicle: 'Honda Civic', late: true }] });
  assert.deepEqual([glanceForApp(boss, '1.0.38 ios').work?.kind, glanceForApp(boss, '1.0.37 ios').work], ['late', null], 'an Admin card from the build that draws it');
  const far = glanceView({ now, roles: { admin: false, staff: false, owner: false, renter: true }, need: null, handovers: null,
    trip: { number: 'CC-3', car: 'x', label: 'y', until: '2026-12-20T22:00:00.000Z' }, earned: null });
  assert.equal(far.trip, null);
  assert.equal(far.cards.length, 1);
});

// REQ-1123 (Dec 24): the widget's board: each kind of person gets their own figures, a week of money by Toronto day, and no renter's name
test('REQ-1123: the widget board has the Admin figures and money by Toronto day, and names no person', async () => {
  const { glanceView, moneyWeek } = await import('../glance/model.ts');
  const now = '2026-12-24T15:00:00.000Z';
  const no = { admin: false, staff: false, owner: false, renter: false };
  const handovers = [{ booking_number: 'CC-2', kind: 'pickup' as const, at: '2026-12-24T18:00:00.000Z', vehicle: '2022 Kia Soul', late: false, renter: 'Jane Person' },
    { booking_number: 'CC-4', kind: 'pickup' as const, at: '2026-12-24T14:00:00.000Z', vehicle: '2021 Ram 1500', late: false, renter: 'Jane Person' }];
  // 11:30 p.m. Dec 23 in Toronto is Dec 24 in UTC: it counts for the 23rd
  const paid = [{ at: '2026-12-24T04:30:00.000Z', cents: 50_000 }, { at: '2026-12-24T14:00:00.000Z', cents: 100_000 }];
  const b = glanceView({ now, roles: { ...no, admin: true }, need: 9, handovers, trip: null, earned: null, paid,
    dash: { requests: [{ awaiting_renter: false }, { awaiting_renter: true }], late: [{}], rented: { on_rent: 23 }, cash: { in_cents: 4_826_000 } } }).board!;
  assert.deepEqual(b.stats.map((s) => `${s.value} ${s.label}`), ['1 Requests', '23 On rent', '1 Late', '$48.3k This month']);
  assert.equal(b.lead.value, '9');
  assert.equal(b.chart!.value, '$1,500');
  assert.deepEqual(moneyWeek(now, paid).days.map((d) => d.share), [0, 0, 0, 0, 0, 0.5, 1]);
  assert.deepEqual(b.next.map((n) => `${n.time} ${n.car}`), ['Late Ram 1500', '1:00 p.m. Kia Soul']);
  assert.ok(!JSON.stringify(b).includes('Jane'));
  // the money never reaches staff, and a read that failed is left out, not shown as zero
  const staff = glanceView({ now, roles: { ...no, staff: true }, need: null, handovers, trip: null, earned: null, paid }).board!;
  assert.ok(!JSON.stringify(staff).includes('$'));
  assert.deepEqual(glanceView({ now, roles: { ...no, admin: true }, need: 2, handovers, trip: null, earned: null, dash: null, paid: null }).board!.stats.map((s) => s.label), ['Late']);

  // REQ-1369 (Dec 24): the choices of the widget: only the person's own, no name, each car with its own picture or none, and money
  // only on a face marked so (never on the Lock Screen)
  const pic = { url: 'https://site.test/cutout/480/a.webp', width: 480, height: 190 };
  const stage = { ...pic, url: 'https://site.test/cutout/480/stage.webp' };
  const faces = (g: Partial<Parameters<typeof glanceView>[0]>) => glanceView({ now, roles: no, need: null, handovers: null, trip: null, earned: null, pics: { cars: { 'CC-2': pic, 'v:2022 Kia Soul': pic }, stage }, ...g }).faces!;
  const dash = { requests: [{ awaiting_renter: false }], late: [{}], rented: { on_rent: 23, not_recorded: 2 }, cash: { in_cents: 4_826_000 } };
  const admin = faces({ roles: { ...no, admin: true }, need: 9, handovers, dash });
  assert.deepEqual(admin.map((f) => `${f.key} ${f.value}`), ['out 23', 'today 2', 'late 1', 'requests 1', 'todo 9']);
  assert.deepEqual([admin[0]!.chip?.text, admin[0]!.car.name, admin[0]!.car.time, admin[0]!.car.pic], ['1 late', 'Kia Soul', '1:00 p.m.', pic]);
  assert.deepEqual(admin[0]!.stats.map((s) => `${s.value} ${s.label}`), ['2 No check-in', '1 Requests', '9 To do']);
  assert.deepEqual([admin[2]!.car.name, admin[2]!.car.pic], ['Ram 1500', null], 'a car without a cutout never gets another car');
  assert.equal(faces({ roles: { ...no, admin: true }, need: null, handovers: null, dash: null }).length, 0, 'a read that failed is never a zero');
  const sales = { active: 5, open_pool: 8, month: { won: 12 } };
  assert.deepEqual(faces({ roles: { ...no, staff: true }, handovers, sales }).map((f) => f.key), ['job', 'day', 'leads', 'won']);
  assert.deepEqual([faces({ roles: { ...no, staff: true }, handovers })[0]!.value, faces({ roles: { ...no, staff: true }, handovers })[0]!.chip?.text], ['9:00', '1 late'], 'a late job keeps its own time');
  assert.deepEqual(faces({ roles: { ...no, staff: true }, handovers: [], sales }).map((f) => f.key), ['leads', 'won', 'job', 'day']);
  const owner = faces({ roles: { ...no, owner: true }, carsOut: ['2022 Kia Soul'], ownerCars: 3, earned: { cents: 412_000, final: false },
    ownerTrips: [{ booking_number: 'CC-2', vehicle_name: '2022 Kia Soul', status: 'on_rent', pickup_at: '2026-12-20T15:00:00Z', return_at: '2026-12-28T15:00:00Z', days: 8 }] });
  assert.deepEqual(owner.map((f) => `${f.key} ${f.value} ${f.money}`), ['cars 1/3 false', 'days 8 false', 'earned $4,120 true']);
  assert.deepEqual([owner[0]!.car.time, owner[0]!.car.pic], ['Dec 28', pic]);
  const renter = { roles: { ...no, renter: true }, rewards: { points: '1,240', tier: 'Silver', line: '260 points to Gold' } };
  assert.deepEqual(faces({ ...renter, trip: { number: 'CC-2', car: '2022 Kia Soul', label: 'Pickup in', until: '2026-12-26T19:00:00Z' } }).map((f) => `${f.key} ${f.label}`), ['trip Check-in in', 'rewards Points']);
  assert.deepEqual(faces(renter).map((f) => f.key), ['book', 'rewards']);
  for (const f of [...admin, ...owner]) assert.match(f.key, /^[a-z]+$/, 'a choice is a Swift identifier');
  assert.ok(!JSON.stringify(admin).includes('Jane'));
  assert.ok(![...admin, ...faces({ roles: { ...no, staff: true }, handovers, sales })].some((f) => JSON.stringify(f).includes('$')));
});

// REQ-1190 (Dec 19): every long text box takes a spoken answer in the renter and owner portals and in the app
test('the app has a voice route and the renter and owner portals mount the Speak button', async () => {
  const { readFileSync } = await import('node:fs');
  assert.equal(def('msg.voice').multipart, true);
  for (const f of ['src/app/account/layout.tsx', 'src/app/owner/layout.tsx']) assert.match(readFileSync(f, 'utf8'), /<VoiceEnhancer \/>/, f);
  assert.doesNotMatch(readFileSync('src/app/api/bug-report/transcribe/route.ts', 'utf8'), /rolesOf/);
});

test('REQ-1126: an app build from before the class rename gets the names its styles know, and only class names change', () => {
  const nodes = [{ t: 'el', tag: 'div', a: { className: 'adm adm-card pt-card adm__who', id: 'adm-x', href: '/admin' }, kids: [{ t: 'text', v: 'adm-card' }] }, { t: 'c', c: 'x#Y', p: { className: 'admin adm-b', kids: { $nodes: [{ t: 'el', tag: 'p', a: { className: 'badm-x adm-note' }, kids: [] }] } } }];
  assert.deepEqual(oldSkin(nodes), [{ t: 'el', tag: 'div', a: { className: 'ad ad-card pt-card ad__who', id: 'adm-x', href: '/admin' }, kids: [{ t: 'text', v: 'adm-card' }] }, { t: 'c', c: 'x#Y', p: { className: 'admin ad-b', kids: { $nodes: [{ t: 'el', tag: 'p', a: { className: 'badm-x ad-note' }, kids: [] }] } } }]);
});

test('REQ-1322: a page style reaches the app only as the plain values it draws', () => {
  assert.equal(screenStyle({ background: 'var(--fd-hair)', left: '12.5%' }), 'backgroundColor:#C9C9C9;left:12.5%');
  assert.equal(screenStyle({ width: '40%', background: 'var(--red-600)' }), 'width:40%;backgroundColor:#D0111B');
  assert.equal(screenStyle({ position: 'absolute', inset: '0 auto 0 0', borderRadius: 'var(--r-1)' }), 'position:absolute;top:0;bottom:0;left:0;borderRadius:4');
  assert.equal(screenStyle({ display: 'grid', gridTemplateColumns: 'minmax(7rem, 11rem) 1fr', gap: '0.5rem 1.25rem' }), 'display:grid;tracks:112,fr;rowGap:8;columnGap:20');
  assert.equal(screenStyle({ ['--p']: '0.4', flex: '1 1 100%' }), '--p:0.4;flexGrow:1;flexShrink:1;flexBasis:100%');
  // no picture, no script, no value of another shape
  assert.equal(screenStyle({ background: 'url(https://x.invalid/a.png)', width: 'calc(100% - 1px)', position: 'fixed', color: 'red', ['--x']: 'url(a);b:c' }), undefined);
});

test('REQ-1323: staff on a shared screen use the assistant door, and nobody else is moved off the Admin check', () => {
  for (const kind of ['admin', 'preview']) {
    assert.equal(doorOf(kind, { admin: false, va: 'sales' }), 'va');
    for (const r of [{ admin: true, va: 'sales' }, { admin: true, va: null }, { admin: false, va: null }, null]) assert.equal(doorOf(kind, r), 'admin');
  }
  for (const kind of ['save', 'ops', 'fn']) assert.equal(doorOf(kind, { admin: false, va: 'sales' }), 'admin');
});

test('REQ-1425: a row shows the photo of the car\'s card, a cutout only for a car with no photo', () => {
  const site = 'https://site.test';
  const both = onePic(`${site}/cutout/480/a.webp`, '/photos/480/vehicles/a.jpg/kia.webp', site)!;
  assert.deepEqual([both.cut, both.photo], [null, `${site}/photos/480/vehicles/a.jpg/kia.webp`]);
  assert.equal(bigPic(both).cut, `${site}/cutout/480/a.webp`, 'an older app keeps its cutout on the large stage');
  assert.deepEqual([onePic(`${site}/c.webp`, null, site)!.cut, onePic(null, null, site)], [`${site}/c.webp`, null]);
});
