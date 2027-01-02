import { readFileSync } from 'node:fs';
import { publicRead, tooOld } from './renew.ts';
import { wentThrough } from './acted.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ownMessages, sitePath, targetFor } from './links.ts';
import { isSensitive, LOCK_AFTER_MS, onBackground, onForeground, onUnlocked, type LockState } from './lock.ts';
import { cancelled, createRequest, getRequest, none } from './passkey.ts';
import { addDays, ago, carName, daysBetween, money, torontoDay, when } from './format.ts';
import { mustChoosePortal, onlyPortal, tabsFor } from './roles.ts';
import { packSnapshot, readSnapshot, SNAPSHOT_MAX_CHARS, SNAPSHOT_MAX_MS } from './snapshot.ts';

const J = '3f2c1a9e-77aa-4b0e-9c1d-000000000001';
test('links: pages the app has open as screens', () => {
  const screen = (href: string) => ({ kind: 'screen', href });
  assert.deepEqual(targetFor('https://carmacars.ca/cars/2023-honda-civic-lx'), screen('/car/2023-honda-civic-lx'));
  assert.deepEqual(targetFor('https://www.carmacars.ca/account/bookings/cc-1042'), screen('/trip/CC-1042'));
  assert.deepEqual(targetFor('/account/bookings/CC-1042/checkout?signed=1#pay'), screen('/trip/CC-1042/pay'));
  assert.deepEqual(targetFor('/account/bookings/CC-1042/checkout'), screen('/trip/CC-1042/pay'));
  assert.deepEqual(targetFor('/account/bookings/CC-1042/verify'), screen('/trip/CC-1042/verify'));
  assert.deepEqual(targetFor('/account/bookings/CC-1042/pickup'), screen('/trip/CC-1042/checkin'));
  // REQ-844: staff pages are the website's own pages drawn natively
  assert.deepEqual(targetFor(`/staff/field/jobs/${J}`), screen(`/s?path=${encodeURIComponent(`/staff/field/jobs/${J}`)}`));
  assert.deepEqual(targetFor(`https://carmacars.ca/staff/sales-leads/${J}?from=alert`), screen(`/s?path=${encodeURIComponent(`/staff/sales-leads/${J}?from=alert`)}`));
  assert.deepEqual(targetFor('/owner/statements/ST-1029'), screen('/owner/statements/ST-1029'));
  assert.deepEqual(targetFor('carmacars://account'), screen('/trips'));
  assert.deepEqual(targetFor('https://carmacars.ca/'), screen('/'));
  // REQ-844: the public pages and deals open as native screens; /cars keeps valid dates only
  assert.deepEqual(targetFor('/terms'), screen('/info/terms'));
  assert.deepEqual(targetFor('https://carmacars.ca/contact#form'), screen('/info/contact'));
  assert.deepEqual(targetFor('/deals/boxing-day'), screen('/deal/boxing-day'));
  assert.deepEqual(targetFor('/cars?from=2026-12-20&to=2026-12-22'), screen('/cars?from=2026-12-20&to=2026-12-22'));
  assert.deepEqual(targetFor('/cars?from=x&to=y'), screen('/cars'));
});
test('links: Messages opens the app\'s own screen for a person with one portal, never the wrong side of one with two (REQ-1323)', () => {
  const at = (p: string) => (targetFor(p) as { href: string }).href;
  assert.equal(ownMessages(at('/owner/messages'), { owner: true }), '/inbox');
  assert.equal(ownMessages(at('/account/messages'), {}), '/inbox');
  assert.equal(ownMessages(at('/account/messages'), { owner: true }), at('/account/messages'));
  assert.equal(ownMessages(at('/owner/messages'), { owner: true, admin: true }), at('/owner/messages'));
  assert.equal(ownMessages('/owner/money', { owner: true }), '/owner/money');
});
test('links: every other portal page is the page itself as a native screen, with its query (REQ-844)', () => {
  assert.deepEqual(targetFor('https://carmacars.ca/admin/bookings?status=on_rent'), { kind: 'screen', href: '/s?path=%2Fadmin%2Fbookings%3Fstatus%3Don_rent' });
  // REQ-1328: the "On the phone with" alert keeps the company it opens
  assert.deepEqual(targetFor('/staff/insurance-replacements?insurer_call=1a.2b'), { kind: 'screen', href: '/s?path=%2Fstaff%2Finsurance-replacements%3Finsurer_call%3D1a.2b' });
  assert.deepEqual(targetFor('/staff/tolls#x'), { kind: 'screen', href: '/s?path=%2Fstaff%2Ftolls' });
  assert.deepEqual(targetFor('/staffing'), { kind: 'web', path: '/staffing' });
  assert.deepEqual(targetFor('/pay/abc123'), { kind: 'web', path: '/pay/abc123' });
  // REQ-844 slice 1: the account pages and the link pages are native screens now (links-account.ts)
  assert.deepEqual(targetFor('/account/profile'), { kind: 'screen', href: '/account/profile' });
  assert.deepEqual(targetFor('/pay/abc12345'), { kind: 'screen', href: '/link/pay/abc12345' });
});
test('links: the address the phone hands over when a link opens the app is read the same way', () => {
  // expo-router gives the whole link or only its path, depending on how the app was opened
  assert.deepEqual(targetFor('https://carmacars.ca/account/bookings/CC-1042/checkout#pay'), { kind: 'screen', href: '/trip/CC-1042/pay' });
  assert.deepEqual(targetFor('/staff/field'), { kind: 'screen', href: '/s?path=%2Fstaff%2Ffield' });
  assert.deepEqual(targetFor('carmacars://staff/sales-leads'), { kind: 'screen', href: '/s?path=%2Fstaff%2Fsales-leads' });
  assert.deepEqual(targetFor('carmacars://'), { kind: 'screen', href: '/' });
});
test('links: another site, a look-alike host, plain http and script URLs go nowhere', () => {
  for (const bad of ['https://evil.example.test/account', 'https://carmacars.ca.evil.example.test/account', 'https://carmacars.ca@evil.example.test/', 'http://carmacars.ca/account', 'javascript:alert(1)',
    '//evil.example.test/x', '/\\evil.example.test', 'https://carmacars.ca/a b', '', null]) assert.equal(targetFor(bad), null, String(bad));
  assert.equal(sitePath('https://carmacars.ca/cars?x=1#y'), '/cars?x=1#y');
});

const lock = (o: Partial<LockState> = {}): LockState => ({ enabled: true, signedIn: true, locked: false, backgroundAt: null, ...o });
test('app lock: locks after five minutes away and at a cold start, only when it is on and someone is signed in', () => {
  const t = 1_000_000;
  const away = (ms: number, s = lock()) => onForeground(onBackground(s, t), t + ms);
  assert.equal(away(LOCK_AFTER_MS - 1).locked, false);
  assert.equal(away(LOCK_AFTER_MS).locked, true);
  assert.equal(away(LOCK_AFTER_MS, lock({ enabled: false })).locked, false);
  assert.equal(away(LOCK_AFTER_MS, lock({ signedIn: false })).locked, false);
  assert.equal(onForeground(lock(), t, true).locked, true);
  assert.equal(onForeground(lock({ enabled: false }), t, true).locked, false);
  // the phone's clock moved backwards while away: locked, not trusted
  assert.equal(onForeground(onBackground(lock(), t), t - 5000).locked, true);
  // the first time in the background is the one that counts (a second "inactive" event does not reset it)
  assert.equal(onForeground(onBackground(onBackground(lock(), t), t + LOCK_AFTER_MS), t + LOCK_AFTER_MS + 1).locked, true);
  assert.equal(onUnlocked(away(LOCK_AFTER_MS)).locked, false);
  // still locked when the app is opened again without unlocking
  assert.equal(onForeground(lock({ locked: true }), t).locked, true);
  // REQ-1323: money that leaves asks for the face at that moment, through an assistant's door too
  assert.deepEqual([isSensitive('payout_approve'), isSensitive('common.va', { action: 'refund_issue' }), isSensitive('common.va', { action: 'task_done' }), isSensitive('lead_claim')], [true, true, false, false]);
});

test('passkeys: the phone is asked for a key bound to the site, kept on the phone, with the screen lock', () => {
  const o = { challenge_id: 'c1', challenge: 'abc_-', rp_id: 'carmacars.ca', rp_name: 'CarmaCars', user: { id: J, name: 'rita@example.test', display_name: 'Rita Renter' }, exclude: ['cred1'] };
  const c = createRequest(o);
  assert.equal(c.rp.id, 'carmacars.ca');
  assert.equal(c.authenticatorSelection.userVerification, 'required');
  assert.equal(c.authenticatorSelection.residentKey, 'required');
  assert.deepEqual(c.excludeCredentials, [{ type: 'public-key', id: 'cred1' }]);
  assert.equal(Buffer.from(c.user.id, 'base64url').toString(), J);
  assert.match(c.user.id, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(getRequest(o), { challenge: 'abc_-', rpId: 'carmacars.ca', timeout: 120_000, userVerification: 'required' });
  assert.throws(() => createRequest({ ...o, user: undefined }));
  assert.equal(cancelled({ error: 'UserCancelled' }), true);
  assert.equal(cancelled(new Error('The server refused')), false);
  assert.equal(none({ error: 'NoCredentials' }), true);
});

test('words: money, Toronto time whatever the phone\'s zone, and ages', () => {
  assert.equal(money(12345), '$123.45');
  assert.equal(money(120000), '$1,200');
  assert.equal(money(-500), '-$5');
  assert.equal(money(null), '');
  assert.match(when('2026-11-20T15:00:00Z'), /^Fri, Nov 20, 10:00 a\.m\.$/);
  assert.equal(when('2026-11-21T03:30:00Z', false), 'Fri, Nov 20');
  assert.equal(torontoDay(new Date('2026-11-21T03:30:00Z')), '2026-11-20');
  assert.equal(addDays('2026-11-30', 2), '2026-12-02');
  assert.equal(daysBetween('2026-11-20', '2026-11-24'), 4);
  assert.equal(carName({ vehicle_year: 2023, vehicle_make: 'Honda', vehicle_model: 'Civic' }), '2023 Honda Civic');
  assert.equal(ago('2026-11-20T15:00:00Z', Date.parse('2026-11-20T15:12:00Z')), '12 min ago');
});

test('launch snapshot: shown at once only when it is the same shape, recent, and the same person (r49, reel 7)', () => {
  const now = Date.UTC(2026, 10, 23, 15);
  const me = { user: { id: 'u1' }, roles: { renter: true } };
  const raw = packSnapshot(me, 'u1', now)!;
  assert.deepEqual(readSnapshot(raw, now + 1000, 'u1'), me);
  assert.equal(readSnapshot(raw, now + 1000, 'u2'), null, 'another person never sees the last account');
  assert.equal(readSnapshot(raw, now + 1000, null), null, 'signed out: no account');
  assert.equal(readSnapshot(raw, now + SNAPSHOT_MAX_MS + 1, 'u1'), null, 'too old: wait for the server');
  assert.equal(readSnapshot(raw.replace('"v":1', '"v":0'), now, 'u1'), null);
  assert.equal(readSnapshot('not json', now), null);
  assert.equal(readSnapshot(null, now), null);
  const cfg = { brand: 'CarmaCars' };
  assert.deepEqual(readSnapshot(packSnapshot(cfg, null, now), now), cfg, 'the settings are read whoever is signed in');
  assert.equal(packSnapshot({ big: 'x'.repeat(SNAPSHOT_MAX_CHARS) }, null, now), null, 'too big to keep');
});

test('REQ-1123: widget data never holds a null (a property list cannot, Dec 13 launch crash), and never says "Sign in" before the app has spoken', async () => {
  const { choicesOf, fitPics, glanceProps, glanceTimeline, keepWidget, picsOf, PIC_MAX, PICS_MAX, sheetOf } = await import('../widgets/props.ts');
  const { readFileSync, readdirSync } = await import('node:fs');
  const { join, dirname } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const noNull = (v: unknown): boolean => v !== null && (typeof v !== 'object' || Object.values(v as object).every(noNull));
  const pic = (url: string) => ({ url, width: 480, height: 190 });
  const car = { note: 'Check-out', name: 'Kia Soul', time: '2:00 p.m.', late: false, path: '/', pic: pic('a') };
  const face = { key: 'trip', name: 'My booking', label: 'Return in', value: '', until: '2026-12-24T19:00:00.000Z', chip: null, path: '/', icon: 'out' as const, car, stats: [], next: [{ ...car, pic: pic('b') }, { ...car, pic: null }, car], nothing: '', money: false };
  const p = glanceProps([face], 'in', '2026-12-24T15:00:00.000Z', 'trip', { a: 'x' });
  for (const x of [glanceProps(null, 'out'), glanceProps([], 'in'), p]) assert.ok(noNull(x) && Object.values(x).every((v) => typeof v === 'string'), JSON.stringify(x));
  assert.deepEqual(JSON.parse(p.faces), [face]);
  // it draws again when the countdown ends and when the figures are a day old
  assert.deepEqual(glanceTimeline(p, Date.parse('2026-12-24T15:00:00.000Z')).map((e) => e.date.toISOString()), ['2026-12-24T15:00:00.000Z', '2026-12-24T19:00:00.000Z', '2026-12-25T11:00:01.000Z']);
  // REQ-1369: the car on the stage first, each picture once, and never more than the keychain and a widget's memory hold
  assert.deepEqual(picsOf([face]), ['a', 'b']);
  assert.deepEqual(Object.keys(fitPics([{ url: 'big', src: 'x'.repeat(PIC_MAX + 1) }, ...['a', 'b', 'c', 'd', 'e'].map((url) => ({ url, src: 'x'.repeat(PICS_MAX / 4) }))])), ['a', 'b', 'c', 'd']);
  assert.deepEqual(choicesOf([face]), [{ name: 'Automatic', value: 'auto' }, { name: 'My booking', value: 'trip' }]);
  // REQ-1369: Apple's sheet writes the stored value beside Show: the name itself (it said "auto")
  assert.deepEqual(sheetOf(choicesOf([face])), [{ name: 'Automatic', value: 'Automatic' }, { name: 'My booking', value: 'My booking' }]);
  // REQ-1123: a refused widget is created again once, and only a second refusal is told, once
  let made = 0; let told = 0; const hear = () => { told += 1; }; const no = async () => { throw new Error('without a layout'); };
  assert.equal(await keepWidget(async (w: number) => (w ? true : no()), () => 0, () => { made += 1; return 1; }, hear), true);
  assert.equal(told, 0);
  assert.equal(await keepWidget(no, () => 0, () => { made += 1; return 1; }, hear), false);
  assert.equal(made, 2); assert.equal(told, 1);
  // the starting data each widget registers at launch: no null literal in createWidget's last argument
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'widgets');
  let seen = 0;
  for (const f of readdirSync(dir).filter((n) => /\.tsx$/.test(n))) {
    const m = /createWidget<[^>]*>\([^)]*?,\s*[A-Za-z]+,\s*(\{[^}]*\})\)/.exec(readFileSync(join(dir, f), 'utf8'));
    if (!m) continue;
    seen += 1;
    assert.ok(!/\bnull\b|\bundefined\b/.test(m[1] ?? ''), `${f}: ${m[1]}`);
    assert.match(m[1] ?? '', /state: 'new'/, `${f} starts with "Open CarmaCars", not "Sign in"`);
  }
  assert.equal(seen, 2);
});

// Dec 13 to Dec 23: every store build was signed without the shared storage, so widgets said "Sign in" to people who were
// signed in and a Live Activity was an empty black box. The build's own settings are read here as prebuild makes them.
test('REQ-1123: the app and its widget share one keychain group, and the sign-in stays in the app\'s own', async () => {
  const { readFileSync } = await import('node:fs');
  const { join, dirname } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
  const plugin = readFileSync(join(root, 'plugins/with-carmacars.js'), 'utf8');
  assert.match(plugin, /\['keychain-access-groups'\] = \[`\$\{TEAM\}\.\$\{c\.ios\.bundleIdentifier\}`, WIDGET_GROUP\]/, 'the app\'s own group is first: new sign-ins are kept there');
  const swift = readFileSync(join(root, 'plugins/WidgetsStorage.swift'), 'utf8');
  assert.match(swift, /kSecAttrAccessGroup as String: group/);
  assert.match(swift, /AfterFirstUnlockThisDeviceOnly/, 'readable on a locked phone');
  // the same storage calls as the expo-widgets version installed
  const calls = (s: string) => [...s.matchAll(/static func (set|get\w+|removeObject)\(([^)]*)\)/g)].map((m) => `${m[1]}(${m[2]})`).sort();
  const installed = join(root, 'node_modules/expo-widgets/ios/WidgetsStorage.swift');
  assert.deepEqual(calls(swift), calls(readFileSync(installed, 'utf8')));
  const wf = readFileSync(join(root, '../../.github/workflows/apps-native.yml'), 'utf8');
  assert.match(wf, /check-ipa-entitlements\.sh build\/CarmaCars\.ipa/, 'the signed app is checked before any upload');
  // Dec 24: the box stayed after the app was opened. The changes to expo-widgets apply to the installed version, once however often prebuild runs
  const { cpSync, mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { createRequire } = await import('node:module');
  const lib = mkdtempSync(join(tmpdir(), 'expo-widgets-'));
  cpSync(join(root, 'node_modules/expo-widgets/ios'), lib, { recursive: true });
  const { neverEmpty, withControl } = createRequire(import.meta.url)('../../plugins/with-carmacars.js') as { neverEmpty(lib: string): void; withControl(index: string): string };
  neverEmpty(lib); neverEmpty(lib);
  const factory = readFileSync(join(lib, 'LiveActivityFactory.swift'), 'utf8');
  assert.equal(factory.split('Self.clearEnded()').length - 1, 2, 'an activity iOS ended is taken away when the app starts and each time it looks');
  assert.match(factory, /where activity\.activityState == \.ended \{\n\s+Task \{ await activity\.end\(nil, dismissalPolicy: \.immediate\) \}/);
  // REQ-1323: the changes to the screens library too: a page at its top stays clear of the iPhone's bar when a keyboard is spoken of
  const { barFollows } = createRequire(import.meta.url)('../../plugins/with-carmacars.js') as { barFollows(lib: string): void };
  const screens = mkdtempSync(join(tmpdir(), 'screens-'));
  cpSync(join(root, 'node_modules/react-native-screens/ios'), screens, { recursive: true });
  barFollows(screens); barFollows(screens);
  const screen = readFileSync(join(screens, 'RNSScreen.mm'), 'utf8');
  assert.equal(screen.split('@implementation CarmaListTop').length, 2);
  assert.equal(screen.split('#import <objc/runtime.h>').length, 2);
  assert.match(screen, /fmax\(y, -bar\)/);
  // REQ-1323: a list goes to another page only after its first bar let go of it, and fast letters stay in order: both hang on React Native's own names
  assert.equal(screen.split('[CarmaListTop list:').length, 3);
  const rn = join(root, 'node_modules/react-native/React/Fabric/Mounting/ComponentViews');
  assert.match(readFileSync(join(rn, 'TextInput/RCTTextInputComponentView.mm'), 'utf8'), /- \(BOOL\)_textOf:\(NSAttributedString \*\)newText equals:/);
  assert.match(readFileSync(join(rn, 'TextInput/RCTTextInputComponentView.mm'), 'utf8'), /\*_backedTextInputView;/);
  assert.match(readFileSync(join(rn, 'ScrollView/RCTScrollViewComponentView.mm'), 'utf8'), /- \(void\)prepareForRecycle/);
  // REQ-1428: a sideways stroke in a signature box went back and closed the page: every view that takes a drag itself is named,
  // and the swipe back does not start in one
  const { OWN_DRAG } = await import('../ui/hold-page.ts');
  const stack = readFileSync(join(screens, 'RNSScreenStack.mm'), 'utf8');
  assert.equal(stack.split(`nativeId isEqualToString:@"${OWN_DRAG}"`).length, 2);
  assert.equal(stack.split('#import <React/RCTViewComponentView.h>').length, 2);
  const { readdirSync } = await import('node:fs');
  for (const dir of ['src', 'app']) for (const f of readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' })) {
    if (!f.endsWith('.tsx') || f.endsWith('pull-actions.tsx')) continue; // pulled down only
    for (const m of readFileSync(join(root, dir, f), 'utf8').matchAll(/(\S+ )\{\.\.\.\w+\.panHandlers\}/g)) assert.match(m[1] ?? '', /OWN_DRAG\} $/, `${f}: a view with panHandlers says nativeID={OWN_DRAG}`);
  }
  // REQ-084: the Control Center button is in the extension once, is told of new figures, and never says an amount
  const control = withControl(withControl('struct X: WidgetBundle {\n    WidgetLiveActivity()\n}'));
  assert.equal(control.split('struct CarmaCarsControl').length, 2);
  assert.match(control, /if #available\(iOS 18\.0, \*\) \{\n\s+CarmaCarsControl\(\)/);
  assert.match(control, /value\.contains\("\$"\) \? "Your earnings"/);
  assert.match(readFileSync(join(lib, 'WidgetObject.swift'), 'utf8'), /reloadControls\(ofKind: "CarmaCarsControl"\)/);
});

test('REQ-1039: a #part or ?tab link belongs to the page it is on', async () => {
  const { onPage } = await import('./links.ts');
  assert.deepEqual(onPage('#deposits-back', '/staff/money?tab=todo'), { full: '/staff/money?tab=todo#deposits-back', to: '/staff/money?tab=todo', hash: 'deposits-back' });
  assert.equal(onPage('/staff/money#statements', '/staff/money')?.hash, 'statements');
  assert.equal(onPage('?tab=finance', '/staff/money?tab=todo')?.to, '/staff/money?tab=finance');
  assert.equal(onPage('/staff/bookings', '/staff/money'), null);
});

test('REQ-1132: a tab without a button stays reachable (no href: null, which Expo Router 58 sends back home)', async () => {
  const { readFileSync } = await import('node:fs');
  const { join, dirname } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'app', '(tabs)', '_layout.tsx'), 'utf8');
  assert.ok(!/href:[^,}]*\bnull\b/.test(src), 'href: null hides the screen as guarded: More > Account and settings went home (Dec 13)');
  assert.ok(/tabBarButton: \(\) => null/.test(src), 'a tab the account does not hold has no button');
});

test('REQ-1253: several portals mean the person picks one; the tabs follow the pick, never Admin by default', () => {
  assert.equal(mustChoosePortal(['admin', 'owner'], null), true);
  assert.equal(mustChoosePortal(['admin', 'owner'], 'gone'), true);
  assert.equal(mustChoosePortal(['admin', 'owner'], 'owner'), false);
  assert.equal(mustChoosePortal(['account'], null), false);
  const r = { admin: true, owner: true, renter: false, va: null, va_functions: [], field: false, investor: false, staff: false } as never;
  assert.equal(tabsFor(r, 'admin')[0], 'todo');
  assert.deepEqual(tabsFor(r, 'owner').includes('todo'), false);
  assert.equal(onlyPortal(r, 'owner').admin, false);
});

test('the page for an unknown address opens the website once, not again for every later screen (REQ-1281)', async () => {
  const { readFileSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const src = readFileSync(fileURLToPath(new URL('../../app/+not-found.tsx', import.meta.url).href), 'utf8');
  assert.match(src, /const \[path\] = useState\(usePathname\(\)\)/);
  // on a page the website sends, a server action in a component's props is a description, not a function (Dec 24: every
  // notification switch failed with "save is not a function")
  const prefs = readFileSync(fileURLToPath(new URL('../ui/clients/settings/NotificationPrefs.tsx', import.meta.url).href), 'utf8');
  assert.match(prefs, /typeof p\.save === 'function' \? await p\.save\(/);
});

test('REQ-1251: every screen with its own list or scroll can be pulled down to refresh', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const root = fileURLToPath(new URL('../../', import.meta.url).href);
  const screens = readdirSync(join(root, 'app'), { recursive: true }).map((f) => join('app', String(f))).filter((f) => f.endsWith('.tsx'));
  assert.ok(screens.length > 20);
  const still = [...screens, 'src/ui/page.tsx'].filter((f) => {
    const src = readFileSync(join(root, f), 'utf8');
    const scrolls = (src.match(/<(?:ScrollView|FlatList|SectionList)\b[^>]*/g) ?? []).some((tag) => !/\bhorizontal\b/.test(tag));
    return scrolls && !/PullActions|RefreshControl|onRefresh/.test(src);
  });
  assert.deepEqual(still, []);
});

test('REQ-1190: a spoken quote shows what was found, and leaves out what was not said', async () => {
  const { extractSpoken, spokenFinds } = await import('../../../../web/src/features/dictation/extract.ts');
  const heard = extractSpoken('Quote for Sample Renter, pick up December 28 at 10 am, 5 days, total 450 dollars', new Date('2026-12-23T15:00:00Z'));
  assert.deepEqual(spokenFinds(heard), [['Renter', 'Sample Renter'], ['Pickup', '2026-12-28 10:00'], ['Return', '2027-01-02 10:00'], ['Days', '5'], ['Total', '$450.00']]);
});

test('REQ-845: a staff list has the pull-down shortcuts too, whichever way it was opened', async () => {
  const { readFileSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const { pullListFor } = await import('../../../../web/src/features/pull-refresh/lists.ts');
  for (const p of ['/staff', '/staff/bookings', '/staff/cars', '/staff/sales-leads']) assert.ok(pullListFor(p)?.actions.length, p);
  assert.match(readFileSync(fileURLToPath(new URL('../ui/screen/portal-page.tsx', import.meta.url).href), 'utf8'), /given \?\? pullListFor\(base\)/);
});

test('REQ-1323: the iPhone Duo keeps one strip free for the clock and camera; no other phone or tablet has one', async () => {
  const { railOf } = await import('./rail.ts');
  assert.deepEqual(railOf({ top: 0, right: 84, bottom: 34, left: 0 }), { side: 'right', width: 84 }); // folded, and open
  assert.deepEqual(railOf({ top: 0, right: 0, bottom: 34, left: 84 }), { side: 'left', width: 84 });
  for (const i of [{ top: 82, right: 0, bottom: 34, left: 0 }, { top: 59, right: 0, bottom: 34, left: 0 }, { top: 0, right: 62, bottom: 21, left: 62 }, { top: 24, right: 0, bottom: 20, left: 0 }]) assert.equal(railOf(i), null);
});

test('REQ-1359: answers typed on a shared phone go at sign-out and before another person, and stay for the same one', async () => {
  const { draftsFor, isDraft } = await import('./drafts.ts');
  assert.deepEqual(draftsFor('a', 'b'), { who: 'b', clear: true });
  assert.deepEqual(draftsFor('a', 'a'), { who: 'a', clear: false });
  assert.deepEqual(draftsFor('a', null), { who: 'a', clear: false }); // the session ran out
  assert.deepEqual(draftsFor(null, 'b'), { who: 'b', clear: false }); // typed before signing in
  const { readFileSync, readdirSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const src = fileURLToPath(new URL('../', import.meta.url).href);
  // every file the app keeps in its document folder is a draft that is cleared, or one of these: a field person's photos not sent yet
  // (kept under the id of who took them, shown to and sent by that person only) and the games' memory
  const names = readdirSync(src, { recursive: true }).map(String).filter((f) => /\.tsx?$/.test(f)).flatMap((f) => [...readFileSync(`${src}/${f}`, 'utf8').matchAll(/Paths\.document, [`']([^`'$]+)/g)].map((m) => m[1]!));
  assert.ok(names.length >= 5);
  for (const n of names) assert.ok(isDraft(n) || isDraft(`${n}x.json`) || ['field-photos', 'camera-queue.json', 'camera-', 'game-memory.json'].includes(n), n);
  const state = readFileSync(`${src}/app-state.tsx`, 'utf8');
  assert.match(state, /async signOut\(\)[^\n]*forgetLoaded\(\); wipeDrafts\(\);/);
});

test('REQ-1323: a screen gets the same action function on every render, so an effect that names it runs once', async () => {
  const { readFileSync } = await import('node:fs');
  // Dec 25: a new function each time made the car filter ask, answer and draw without end, and the app stood still
  assert.match(readFileSync(new URL('../api/portal.ts', import.meta.url).pathname, 'utf8'), /return useCallback\(async [\s\S]+\}, \[api\]\);/);
});

test('REQ-1356: a list whose page set no limit keeps its rows (the limit arrives as null)', async () => {
  const { readFileSync } = await import('node:fs');
  const s = readFileSync(new URL('../ui/screen/c/features/admin/SortTable.tsx', import.meta.url).pathname, 'utf8');
  assert.ok(s.includes('.slice(0, p.max ?? undefined)') && s.includes('fold == null'), 'null read as 0 left every car list empty');
});
test('REQ-1323: back in the app after 10 minutes the cars are read again, a portal page with a form never', () => {
  for (const k of ['book.fleet', 'cars', 'book.car:2020-audi-a5', 'content:home']) assert.ok(publicRead(k), k);
  for (const k of [null, 'screen:/admin/fleet', 'book.wizard:x', 'book.quote:x', 'trips']) assert.ok(!publicRead(k), String(k));
  assert.deepEqual([tooOld(undefined, 9e6), tooOld(0, 9 * 60_000), tooOld(0, 11 * 60_000)], [false, false, true]);
});
test("REQ-1323: the app's own TextInput still knows which field is typed in (a chat did not open on an iPhone Duo without it)", async () => {
  // CI runs this file with nothing installed, so both packages are stand-ins
  const Module = (await import('node:module')).default as unknown as { _load: (name: string, ...rest: unknown[]) => unknown; createRequire: (at: string) => (name: string) => any };
  const State = { currentlyFocusedInput: () => null };
  const fake: Record<string, unknown> = { react: { createContext: () => ({}), createElement: () => null },
    'react-native': { Text: () => null, TextInput: Object.assign(() => null, { State }), ScrollView: () => null, Platform: { OS: 'ios' } } };
  const load = Module._load;
  Module._load = (name, ...rest) => fake[name] ?? load(name, ...rest);
  try {
    const rn = Module.createRequire(import.meta.url)('../rn.js');
    assert.equal(rn.TextInput.State, State); assert.equal(typeof rn.ScrollView, 'function', 'a page makes room for the keyboard');
  } finally { Module._load = load; }
});
test('money: a declined card is never shown as paid on the button (REQ-1427)', () => {
  assert.equal(wentThrough({ ok: true, data: { ok: false, message: 'Declined' } }), false);
  assert.equal(wentThrough({ ok: true, data: { sent: { ok: false } } }), false);
  assert.equal(wentThrough({ ok: false }), false);
  assert.equal(wentThrough({ ok: true, data: { provider: 'airwallex', clientSecret: 'x' } }), false); // the card form opens: nothing is paid yet
  assert.equal(wentThrough({ ok: true, data: { url: '/pay/x' } }), false);
  assert.ok(wentThrough({ ok: true, data: { ok: true, sent: { ok: true } } }) && wentThrough({ ok: true, data: null }) && wentThrough({ ok: true }));
});

test('REQ-1529: a tapped alert knows its page on both phones, for a plain tap and for its buttons', async () => {
  const { alertData, alertUrl } = await import('./alert-tap.ts');
  const { readFileSync } = await import('node:fs');
  const url = '/staff/messages?c=r:42';
  // iPhone, as expo-notifications gives an alert sent through Firebase: no content.data, everything in the trigger's payload
  const iphone = { content: { data: null }, trigger: { type: 'push', payload: { aps: { category: 'ccm' }, 'gcm.message_id': '1', url, tag: 'n-1', code: 'msg_renter_wrote' } } };
  assert.equal(alertUrl(iphone), url);
  assert.deepEqual(alertData(iphone), { url, tag: 'n-1', code: 'msg_renter_wrote' }, 'Remind me in an hour keeps the page');
  assert.equal(alertUrl({ content: { data: { url } }, trigger: { type: 'timeInterval' } }), url, 'the reminder itself');
  assert.equal(alertUrl({ content: { data: {} }, trigger: { type: 'push', remoteMessage: { data: { url } } } }), url, 'Android');
  assert.equal(alertUrl({ content: {}, trigger: null }), null);
  // every action of the alert reads it that way: content.data alone is empty on an iPhone
  const src = readFileSync(new URL('../push/index.ts', import.meta.url).pathname, 'utf8');
  assert.ok(!/content\.data|\bc\.data/.test(src), 'src/push reads an alert through logic/alert-tap.ts');
});

// REQ-1560: an agent's question opens by itself, never over typing or a call, and once
test('a question for a person opens its page by itself when the person is free', async () => {
  const { askQueue, opensItself } = await import('./ask-open.ts');
  assert.ok(opensItself('agent_question', '/admin/ask?q=1') && opensItself('agent_question_field', '/staff/field/ask?q=1'));
  assert.ok(!opensItself('request_new', '/admin/ask?q=1') && !opensItself('agent_question', null) && !opensItself(undefined, '/admin/ask?q=1'));
  const m = { active: true, typing: true, busy: false, quiet: false, at: 0 }; const seen: string[] = [];
  const q = askQueue((u) => { seen.push(u); m.busy = true; }, () => m);
  const free = () => { m.typing = m.busy = m.quiet = false; m.at += 10_000; };
  assert.equal(q.add('/admin/ask?q=1'), false, 'typing: the banner shows and it waits');
  m.typing = false; m.busy = true; assert.equal(q.look(), false, 'a call, a signature or a handover: it waits');
  // the older one waits and a newer one comes as the person is free: the older opens, the newer keeps its alert
  free(); assert.equal(q.add('/admin/ask?q=2'), false);
  assert.deepEqual(seen, ['/admin/ask?q=1']);
  free(); assert.equal(q.add('/admin/ask?q=1'), false, 'never the same one twice');
  assert.equal(q.add('/admin/ask?q=2'), true);
  // several alerts in the phone's list as the app opens: one page, and nothing on top of it, also before the page says it is on
  const two = askQueue((u) => { seen.push(u); }, () => m); free(); seen.length = 0;
  assert.deepEqual(['/admin/ask?q=5', '/admin/ask?q=6', '/admin/ask?q=7'].map((u) => two.add(u)), [true, false, false]);
  m.busy = true; m.at += 60_000; assert.equal(two.look(), false, 'the question page is open');
  free(); assert.equal(two.look(), true); assert.deepEqual(seen, ['/admin/ask?q=5', '/admin/ask?q=6']);
  free(); m.quiet = true; assert.equal(two.add('/admin/ask?q=8'), false, 'a customer holds the device');
  // the screens that hold a person say so
  for (const f of ['src/ui/inputs.tsx', 'app/field/job/[id].tsx', 'src/ui/clients/booking/checklist.tsx', 'src/ui/clients/people/EsignFlow.tsx', 'src/ui/clients/sself/EsignFlow.tsx', 'app/s.tsx'])
    assert.match(readFileSync(decodeURIComponent(new URL(`../../${f}`, import.meta.url).pathname), 'utf8'), /^  useHoldsScreen\(/m, `${f} says when it holds the person`);
});
