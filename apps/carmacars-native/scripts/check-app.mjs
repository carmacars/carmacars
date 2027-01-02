// Checks the app's settings before a store build (npm run check; the build workflow runs it first). No device needed:
// it reads what `expo prebuild` will be given and the store listing, and fails on anything an App Store or Play review
// would send back.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STORE = path.resolve(APP, '../carmacars/store');
const problems = [];
const ok = (cond, what) => { if (!cond) problems.push(what); };

const cfg = JSON.parse(execFileSync('npx', ['expo', 'config', '--json', '--type', 'public'], { cwd: APP, encoding: 'utf8', env: { ...process.env, EXPO_NO_TELEMETRY: '1' } }));
const ID = 'ca.carmacars.app';
ok(cfg.ios?.bundleIdentifier === ID && cfg.android?.package === ID, `the bundle id and the package are ${ID}`);
ok(/^\d+\.\d+\.\d+$/.test(cfg.version ?? ''), 'the version is major.minor.patch');
ok(cfg.scheme === 'carmacars', 'the carmacars:// scheme');
const domains = cfg.ios?.associatedDomains ?? [];
ok(domains.includes('applinks:carmacars.ca') && domains.includes('webcredentials:carmacars.ca'), 'universal links and passkeys: applinks and webcredentials for carmacars.ca');
const filters = cfg.android?.intentFilters ?? [];
ok(filters.some((f) => f.autoVerify && (f.data ?? []).some((d) => d.host === 'carmacars.ca' && d.scheme === 'https')), 'Android app links: a verified https filter for carmacars.ca');
ok(!filters.some((f) => (f.data ?? []).some((d) => (d.pathPrefix ?? '/') === '/' || String(d.pathPrefix).startsWith('/api'))), 'Android app links never take /api or every path');
const pm = cfg.ios?.privacyManifests;
ok(pm && pm.NSPrivacyTracking === false && Array.isArray(pm.NSPrivacyTrackingDomains) && pm.NSPrivacyTrackingDomains.length === 0, 'the privacy manifest says no tracking');
ok((pm?.NSPrivacyAccessedAPITypes ?? []).every((t) => (t.NSPrivacyAccessedAPITypeReasons ?? []).length > 0), 'every accessed API in the privacy manifest has a reason');
ok((pm?.NSPrivacyCollectedDataTypes ?? []).every((t) => t.NSPrivacyCollectedDataTypeTracking === false), 'no collected data is used for tracking');
const plist = cfg.ios?.infoPlist ?? {};
for (const k of ['NSCameraUsageDescription', 'NSPhotoLibraryUsageDescription', 'NSLocationWhenInUseUsageDescription', 'NSLocationAlwaysAndWhenInUseUsageDescription', 'NSFaceIDUsageDescription']) ok(typeof plist[k] === 'string' && plist[k].length > 20, `${k} says why, in a sentence`);
ok(plist.ITSAppUsesNonExemptEncryption === false, 'the export compliance answer is set (no non-exempt encryption)');
const blocked = cfg.android?.blockedPermissions ?? [];
// REQ-844: the microphone is used by video calls only, and says so
ok(!blocked.some((p) => p.endsWith('RECORD_AUDIO')) && (cfg.android?.permissions ?? []).some((p) => p.endsWith('RECORD_AUDIO')), 'Android RECORD_AUDIO for video calls');
ok(/call/i.test(plist.NSMicrophoneUsageDescription ?? ''), 'NSMicrophoneUsageDescription says it is for calls');
ok(!(cfg.android?.permissions ?? []).some((p) => /READ_CONTACTS|READ_SMS/.test(p)), 'no permission the app does not use');
for (const p of ['FOREGROUND_SERVICE_MEDIA_PLAYBACK', 'READ_CALENDAR', 'WRITE_CALENDAR']) ok(blocked.some((x) => x.endsWith(p)), `Android ${p} is blocked (not used)`);
// r48 (3350) the live map: background location (staff on shift or on a job) says why, runs as a location foreground service, never off duty
ok(plist.UIViewControllerBasedStatusBarAppearance === true, 'the status bar takes the app\'s colour (iOS 27 SDK): the clock is white on the black header');
ok((plist.UIBackgroundModes ?? []).includes('location'), 'iOS background mode: location (the live map)');
ok(/never taken off duty/i.test(plist.NSLocationAlwaysAndWhenInUseUsageDescription ?? ''), 'the Always location text says it is never taken off duty');
for (const p of ['ACCESS_BACKGROUND_LOCATION', 'FOREGROUND_SERVICE_LOCATION']) ok((cfg.android?.permissions ?? []).some((x) => x.endsWith(p)), `Android ${p} (the live map)`);
ok(!blocked.some((p) => p.endsWith('ACCESS_BACKGROUND_LOCATION')), 'ACCESS_BACKGROUND_LOCATION is not blocked (the live map needs it)');
// REQ-1364: without both, no alert or Dynamic Island card reaches a phone, and nothing else says so (every build until Dec 25)
ok(cfg.ios?.entitlements?.['aps-environment'] === 'production', "alerts come from Apple's live service (aps-environment production)");
ok(/\['expo-widgets', \{[^\n]*enablePushNotifications: true/.test(readFileSync(path.join(APP, 'app.config.ts'), 'utf8')), 'expo-widgets has enablePushNotifications (Dynamic Island cards by push)');
ok((cfg.extra?.apiUrl ?? '').startsWith('https://'), 'the API address is https');

// Apple guideline 5.1.1(v): an app with accounts deletes them from inside the app
ok(existsSync(path.join(APP, 'app/settings/delete-account.tsx')), 'the Delete my account screen exists');
ok(readFileSync(path.join(APP, 'app/(tabs)/profile.tsx'), 'utf8').includes('/settings/delete-account'), 'Profile links to Delete my account');
// every screen a link can open exists
// REQ-844: every href in links.ts and the slice files (links-*.ts) is a screen file under app/
const linkFiles = readdirSync(path.join(APP, 'src/logic')).filter((f) => /^links(-[a-z]+)?\.ts$/.test(f));
const screenExists = (href) => {
  const first = href.split('/')[0];
  return existsSync(path.join(APP, 'app', first)) || existsSync(path.join(APP, 'app', `${first}.tsx`)) || existsSync(path.join(APP, 'app/(tabs)', `${first}.tsx`)) || (first === '' && existsSync(path.join(APP, 'app/(tabs)/index.tsx')));
};
for (const f of linkFiles) {
  const links = readFileSync(path.join(APP, 'src/logic', f), 'utf8');
  for (const m of links.matchAll(/[`']\/([a-z][a-z-]*)(?:[/?$`'])/g)) {
    if (m.index > 0 && /href: $|return $|\? $|: $/.test(links.slice(Math.max(0, m.index - 8), m.index)) && !screenExists(m[1])) problems.push(`${f} opens /${m[1]}, which has no screen`);
  }
}

// the store listing, within each store's limits (apps/carmacars/store, shared with the first app)
const text = (f) => (existsSync(path.join(STORE, f)) ? readFileSync(path.join(STORE, f), 'utf8').trim() : null);
for (const [f, max] of [['ios/en-CA/name.txt', 30], ['ios/en-CA/subtitle.txt', 30], ['ios/en-CA/keywords.txt', 100], ['ios/en-CA/promotional_text.txt', 170], ['ios/en-CA/description.txt', 4000],
  ['android/en-CA/title.txt', 30], ['android/en-CA/short_description.txt', 80], ['android/en-CA/full_description.txt', 4000]]) {
  const t = text(f);
  ok(t !== null && t.length > 0 && t.length <= max, `${f}: present and at most ${max} characters${t ? ` (it has ${t.length})` : ''}`);
}
// REQ-1031: the app's name is just CarmaCars in both stores; "car rental" belongs in the App Store subtitle only
for (const f of ['ios/en-CA/name.txt', 'android/en-CA/title.txt']) ok(text(f) === 'CarmaCars', `${f} is exactly CarmaCars`);
for (const f of ['android/play-icon-512.png', 'android/feature-graphic.png']) ok(existsSync(path.join(STORE, f)), `${f} exists`);
for (const f of ['assets/icon.png', 'assets/icon-foreground.png', 'assets/icon-background.png', 'assets/splash-mark.png', 'assets/notification/icon.png']) ok(existsSync(path.join(APP, f)), `${f} exists`);

// REQ-844: the app's colours and corners are the website's (web/src/styles/tokens.css = web/src/features/design/tokens.ts)
const css = readFileSync(path.resolve(APP, '../../web/src/styles/tokens.css'), 'utf8');
const tokensTs = readFileSync(path.resolve(APP, '../../web/src/features/design/tokens.ts'), 'utf8');
const cssVar = (name) => (new RegExp(`--${name}:\\s*([^;]+);`).exec(css)?.[1] ?? '').trim();
for (const m of tokensTs.matchAll(/'?([a-z0-9-]+)'?: '(#[0-9A-Fa-f]{6})'/g)) ok(cssVar(m[1]).toUpperCase() === m[2].toUpperCase(), `design token ${m[1]} is ${cssVar(m[1]) || 'missing'} in tokens.css, ${m[2]} in tokens.ts`);
for (const m of tokensTs.matchAll(/'((?:ui-)?r-[a-z0-9-]+)': (\d+)/g)) ok(parseInt(cssVar(m[1]), 10) === Number(m[2]), `corner ${m[1]} is ${cssVar(m[1])} in tokens.css, ${m[2]} in tokens.ts`);

// REQ-1427: Metro remembers what 'react-native' is for a folder, not for a file. The app's Pressable (src/touch) alone gets
// React Native's own; with a second file beside it it could get itself, and the app stops at its first button.
{
  const beside = readdirSync(path.join(APP, 'src/touch')).filter((f) => f !== 'index.tsx');
  ok(!beside.length, `src/touch holds index.tsx alone (metro.config.js OWN), not also ${beside.join(', ')}`);
}

// REQ-1039: the app's Button is the site's .btn (tokens.ts BUTTON against core.css, motion.css and motion-kit.css)
{
  const core = readFileSync(path.resolve(APP, '../../web/src/styles/core.css'), 'utf8');
  const motionCss = readFileSync(path.resolve(APP, '../../web/src/styles/motion.css'), 'utf8');
  const kitCss = readFileSync(path.resolve(APP, '../../web/src/styles/motion-kit.css'), 'utf8');
  const rule = (src, sel) => new RegExp(`(?:^|\\n)\\s*${sel.replace(/[.[\]]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(src)?.[1] ?? '';
  const px = (decl, prop) => { const v = new RegExp(`${prop}:\\s*([0-9.]+)(px|rem)`).exec(decl); return v ? Number(v[1]) * (v[2] === 'rem' ? 16 : 1) : NaN; };
  const padX = (decl) => { const v = /padding:\s*[0-9.]+rem\s+([0-9.]+)rem/.exec(decl); return v ? Number(v[1]) * 16 : NaN; };
  const num = (key) => Number(new RegExp(`${key}: ([0-9.]+)`).exec(tokensTs.slice(tokensTs.indexOf('export const BUTTON')))?.[1]);
  const coarseSm = /@media \(pointer: coarse\) \{ \.btn--sm \{ min-height: (\d+)px/.exec(core)?.[1];
  const want = [
    ['md height', px(rule(core, '.btn'), 'min-height'), num('md')], ['sm height (finger)', Number(coarseSm), num('sm')], ['lg height', px(rule(core, '.btn--lg'), 'min-height'), num('lg')],
    ['md padding', padX(rule(core, '.btn')), num('padX: \\{ sm: [0-9.]+, md')], ['--bw', parseFloat(cssVar('bw')), num('border')],
    ['press scale', Number(/\.btn:active[^{]*\{[^}]*scale\(([0-9.]+)\)/.exec(motionCss)?.[1]), num('pressScale')],
    ['ripple ms', Number(/\.btn\.is-ripple::after \{ animation: ripple (\d+)ms/.exec(motionCss)?.[1]), num('ms')],
    ['ledge', Number(/\.btn--primary:not\(\[disabled\]\)[^{]*\{ box-shadow: 0 (\d+)px 0/.exec(kitCss)?.[1]), num('ledge')]
  ];
  for (const [what, site, app] of want) ok(site === app, `button ${what} is ${site} on the site (styles/*.css), ${app} in tokens.ts BUTTON`);
  const dis = /\.btn\[disabled\][^{]*\{ --btn-bg: var\(--([a-z0-9-]+)\); --btn-fg: var\(--([a-z0-9-]+)\)/.exec(core);
  ok(!!dis && tokensTs.includes(`disabled: { bg: '${dis[1]}', fg: '${dis[2]}' }`), `button disabled colours on the site are ${dis?.slice(1).join(' / ')}, tokens.ts BUTTON.disabled differs`);
  ok(/\.btn--primary:active \{ --btn-bg: var\(--red-700\)/.test(core) && tokensTs.includes("primary: 'red-700'"), 'button primary press colour is red-700 on both');
}

// REQ-1039: the app's type is the site's (tokens.ts FONT_SIZE and TYPE against tokens.css and core.css)
{
  const core = readFileSync(path.resolve(APP, '../../web/src/styles/core.css'), 'utf8');
  const at375 = (v) => { const rem = (x) => Number(x) * 16;
    const c = /clamp\(([0-9.]+)rem,\s*([0-9.]+)rem\s*\+\s*([0-9.]+)vw,\s*([0-9.]+)rem\)/.exec(v);
    if (c) return Math.min(Math.max(rem(c[1]), rem(c[2]) + Number(c[3]) * 3.75), rem(c[4]));
    const r = /^([0-9.]+)rem$/.exec(v); return r ? rem(r[1]) : NaN; };
  const sizes = /FONT_SIZE = \{([^}]*)\}/.exec(tokensTs)?.[1] ?? '';
  for (const m of sizes.matchAll(/'?([a-z0-9]+)'?: (\d+)/g)) { const site = at375(cssVar(`fs-${m[1]}`)); ok(Math.abs(site - Number(m[2])) < 1, `font size ${m[1]} is ${site.toFixed(1)} px at 375 on the site, ${m[2]} in tokens.ts`); }
  const types = tokensTs.slice(tokensTs.indexOf('export const TYPE'));
  for (const m of types.matchAll(/'?([a-z0-9-]+)'?: \{ size: '([a-z0-9]+)', weight: (\d+), lh: ([0-9.]+), ls: (-?[0-9.]+) \}/g)) {
    const decl = [...core.matchAll(new RegExp(`(?:^|[\\s,])\\.${m[1]}(?=[\\s,{])[^{]*\\{([^}]*)\\}`, 'gm'))].map((x) => x[1]).join(';');
    const font = /font:\s*(\d+)\s+var\(--fs-([a-z0-9]+)\)\/([0-9.]+)/.exec(decl);
    const size = font?.[2] ?? /font-size:\s*var\(--fs-([a-z0-9]+)\)/.exec(decl)?.[1];
    const weights = [...decl.matchAll(/font-weight:\s*(\d+)/g)].map((x) => Number(x[1]));
    const weight = font ? Number(font[1]) : (weights.at(-1) ?? 400);
    const lhs = [...decl.matchAll(/line-height:\s*([0-9.]+)/g)].map((x) => Number(x[1]));
    const lineH = font ? Number(font[3]) : lhs.at(-1);
    const ls = Number(/letter-spacing:\s*(-?[0-9.]+)em/.exec(decl)?.[1] ?? 0);
    ok(size === m[2] && weight === Number(m[3]) && lineH === Number(m[4]) && ls === Number(m[5]),
      `type .${m[1]} on the site is ${size} ${weight} ${lineH} ${ls}em, tokens.ts TYPE has ${m[2]} ${m[3]} ${m[4]} ${m[5]}em`);
  }
}

// REQ-1039: the car card's drive-off is the site's (tokens.ts CAR_DRIVE against car-card.css)
{
  const cc = readFileSync(path.resolve(APP, '../../web/src/styles/car-card.css'), 'utf8');
  const D = tokensTs.slice(tokensTs.indexOf('export const CAR_DRIVE'));
  const n = (k) => Number(new RegExp(`${k}: (-?[0-9.]+)`).exec(D)?.[1]);
  const x = /@keyframes car-drive-x \{[^@]*?18% \{ transform: translateX\(calc\(var\(--dir, 1\) \* ([0-9.]+)%\)\)[^@]*?100% \{ transform: translateX\(calc\(var\(--dir, 1\) \* -([0-9.]+)%\)\)/.exec(cc);
  const y = /@keyframes car-drive-y \{ 0% \{ transform: none; \} 18% \{ transform: translateY\(([0-9.]+)%\); \} 100% \{ transform: translateY\(-([0-9.]+)%\)/.exec(cc);
  const sq = /@keyframes car-drive-squat \{[^}]*\}\s*18% \{ transform: rotate\(calc\(var\(--dir, 1\) \* (-?[0-9.]+)deg\)\); \}\s*40% \{ transform: rotate\(calc\(var\(--dir, 1\) \* (-?[0-9.]+)deg\)\)[^}]*\}\s*100% \{ transform: rotate\(calc\(var\(--dir, 1\) \* (-?[0-9.]+)deg/.exec(cc);
  const ms = /\.car-drive__car \{ animation: car-drive-x (?:var\(--drive-ms, )?(\d+)ms/.exec(cc)?.[1];
  ok(!!x && Number(x[1]) / 100 === n('back') && Number(x[2]) / 100 === n('out'), `car drive-off x is ${x?.slice(1)} % on the site, CAR_DRIVE back/out differ`);
  ok(!!y && Number(y[1]) / 100 === n('dip') && Number(y[2]) / 100 === n('lift'), `car drive-off y is ${y?.slice(1)} % on the site, CAR_DRIVE dip/lift differ`);
  ok(!!sq && D.includes(`squat: [${sq[1]}, ${sq[2]}, ${sq[3]}]`), `car drive-off squat is ${sq?.slice(1)} deg on the site, CAR_DRIVE squat differs`);
  ok(Number(ms) === n('ms'), `car drive-off is ${ms} ms on the site, ${n('ms')} in CAR_DRIVE`);
}

// REQ-1039: the app's loader, launch screen and page arrival are the site's (tokens.ts LOADER, LAUNCH, PAGE_ENTER and
// design/mark.ts against BrandLoader.tsx, core.css, motion.css and public/favicon.svg)
{
  const W = (f) => readFileSync(path.resolve(APP, '../../web', f), 'utf8');
  const bl = W('src/components/loader/BrandLoader.tsx'), core = W('src/styles/core.css'), mo = W('src/styles/motion.css');
  const sect = (name) => tokensTs.slice(tokensTs.indexOf(`export const ${name}`)).split('\n')[0] + tokensTs.slice(tokensTs.indexOf(`export const ${name}`)).split('\n')[1];
  const L = sect('LOADER'), La = sect('LAUNCH'), P = sect('PAGE_ENTER');
  const has = (T, frag, what) => ok(T.includes(frag), `${what}: tokens.ts should hold "${frag}" (the site's CSS changed?)`);
  const px = /const PX: Record<Size, number> = \{ sm: (\d+), md: (\d+), lg: (\d+) \}/.exec(bl);
  has(L, `size: { sm: ${px?.[1]}, md: ${px?.[2]}, lg: ${px?.[3]} }`, 'loader sizes');
  const pulse = /bl__mark \{ animation: bl-pulse ([0-9.]+)s/.exec(bl), pk = /@keyframes bl-pulse \{ 0%, 100% \{ transform: scale\(([0-9.]+)\); opacity: ([0-9.]+); \} 50% \{ transform: scale\(([0-9.]+)\); opacity: ([0-9.]+); \}/.exec(bl);
  has(L, `pulseMs: ${Math.round(Number(pulse?.[1]) * 1000)}`, 'loader pulse time');
  has(L, `pulse: [${pk?.[1]}, ${pk?.[3]}], pulseOpacity: [${pk?.[2]}, ${pk?.[4]}]`, 'loader pulse');
  const ring = /@keyframes bl-ring \{ 0% \{ transform: scale\(([0-9.]+)\); opacity: ([0-9.]+); \} 100% \{ transform: scale\(([0-9.]+)\)/.exec(bl);
  has(L, `ring: [${ring?.[1]}, ${ring?.[3]}], ringOpacity: ${ring?.[2]}`, 'loader ring');
  const sh = /bl-sh::after \{ animation: bl-shimmer ([0-9.]+)s/.exec(bl);
  has(L, `shimmerMs: ${Math.round(Number(sh?.[1]) * 1000)}`, 'shimmer time');
  const base = /:root \{ --bl-accent: [^;]+; --bl-base: var\(--([a-z0-9-]+), #[0-9A-F]+\); --bl-shine: rgb\(255 255 255 \/ ([0-9.]+)\)/.exec(bl), dark = /\.bl-dark \.bl-sh \{ --bl-base: var\(--([a-z0-9-]+), #[0-9A-F]+\); --bl-shine: rgb\(255 255 255 \/ ([0-9.]+)\)/.exec(bl);
  has(L, `base: '${base?.[1]}', shine: ${base?.[2]}, darkBase: '${dark?.[1]}', darkShine: ${dark?.[2]}`, 'shimmer colours');
  const turn = /\.launch__key \{ animation: launch-turn (\d+)ms (\d+)ms/.exec(core), tk = /@keyframes launch-turn \{ 0% \{ transform: rotate\((-?\d+)deg\) scale\(([0-9.]+)\)/.exec(core);
  has(La, `turnMs: ${turn?.[1]}, delayMs: ${turn?.[2]}, fromDeg: ${tk?.[1]}, fromScale: 0${tk?.[2]}`, 'launch turn');
  const ls = W('src/features/app-shell/LaunchScreen.tsx'), t = /setPhase\('out'\), (\d+)\), b = window\.setTimeout\(\(\) => setPhase\('off'\), (\d+)\)/.exec(ls);
  has(La, `outAtMs: ${t?.[1]}, endMs: ${t?.[2]}`, 'launch timing');
  const pe = /main\.page-enter \{ animation: page-enter (\d+)ms/.exec(mo), pk2 = /@keyframes page-enter \{ from \{ (?:opacity: 0; )?transform: translateY\((\d+)px\)/.exec(mo);
  has(P, `ms: ${pe?.[1]}, rise: ${pk2?.[1]}`, 'page arrival');
  ok(W('public/favicon.svg').trim() === /MARK_SVG = `([^`]*)`/.exec(W('src/features/design/mark.ts'))?.[1], 'design/mark.ts MARK_SVG differs from public/favicon.svg');
}

// REQ-844: a website file the app imports (src -> web/src) imports nothing but other such files, react and packages the
// app itself lists (pdf-lib for the registry form filler): metro bundles it with the app's packages only, so an '@/' path
// or a web-only package there breaks the build on the phone.
const APP_PACKAGES = new Set(Object.keys(JSON.parse(readFileSync(path.join(APP, 'package.json'), 'utf8')).dependencies ?? {}));
const WEB = path.resolve(APP, '../../web/src');
// REQ-1516: a part of the website that a page of a portal draws in the browser needs its counterpart in the app, or the app
// shows an empty place and says nothing (Automatic releases was a heading over a blank page; the Protection Plan's policy
// number had no box). A part that draws nothing by itself, or that the app does in its own way, is named here with the reason.
{
  const OWN = {
    'features/access/RoleSwitcher.tsx#RoleSwitcher': 'the app changes role in More',
    'features/admin/MoreBox.tsx#MoreBox': 'screen/render.tsx draws it as a fold',
    'components/GetForm.tsx#GetForm': 'screen/render.tsx draws it as a form'
  };
  const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : []));
  const has = new Set(Object.keys(OWN));
  for (const f of files(path.join(APP, 'src'))) {
    const text = readFileSync(f, 'utf8');
    const names = Object.fromEntries([...text.matchAll(/\b([A-Z]\w*) = '((?:features|components|app)\/[^'#]+\.tsx)'/g)].map((m) => [m[1], m[2]]));
    for (const m of text.matchAll(/['"`]((?:features|components|app)\/[^'"`#]+#\w+)['"`]/g)) has.add(m[1]);
    for (const m of text.matchAll(/`\$\{([A-Z]\w*)\}#(\w+)`/g)) if (names[m[1]]) has.add(`${names[m[1]]}#${m[2]}`);
  }
  const text = new Map(files(WEB).filter((f) => f.endsWith('.tsx') && !f.includes('.test.')).map((f) => [path.relative(WEB, f), readFileSync(f, 'utf8')]));
  const client = (r) => /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*['"]use client['"]/.test(text.get(r));
  const seenPages = new Set(); const todo = [...text.keys()].filter((r) => /^app\/(admin|staff)\/.*page\.tsx$|^app\/(admin|staff)\/page\.tsx$/.test(r));
  while (todo.length) {
    const r = todo.pop(); if (seenPages.has(r)) continue; seenPages.add(r);
    for (const m of text.get(r).matchAll(/^import (?!type\b)([^;]+?) from '(@\/|\.{1,2}\/)([^']+)'/gm)) {
      const to = (m[2] === '@/' ? m[3] : path.join(path.dirname(r), m[2] + m[3])) + '.tsx';
      if (!text.has(to)) continue;
      if (!client(to)) { todo.push(to); continue; }
      for (const n of m[1].replace(/\btype \w+/g, '').matchAll(/\b([A-Z]\w*[a-z]\w*)\b/g)) {
        if (!new RegExp(`<${n[1]}[\\s/>]`).test(text.get(r))) continue;
        ok(has.has(`${to}#${n[1]}`) || has.has(`${to}#default`), `web/src/${r} draws ${to}#${n[1]}, which the app has no part for: add it under src/ui/clients, or name it in check-app.mjs with the reason`);
      }
    }
  }
}
// REQ-844: a form of a portal page that a server action saves is sent by name (common.formAction): a name that is not there
// was a Save button that did nothing (Triage of a bug report, the week's drafts).
{
  const fns = readFileSync(path.join(WEB, 'server/mobile/portal/fns-common.ts'), 'utf8'); const known = readFileSync(path.join(WEB, 'server/mobile/screen.ts'), 'utf8').match(/Object\.entries\(\{([^}]*)\}\)\.map/)?.[1] ?? '';
  // the same for an action a page binds its arguments to (signing the staff package): a built site shortens function names
  for (const e of readdirSync(path.join(WEB, 'server/mobile/portal'))) for (const [, name] of readFileSync(path.join(WEB, 'server/mobile/portal', e), 'utf8').matchAll(/boundArgs\([^)]*'(\w+)'\)/g)) ok(new RegExp(`\\b${name}\\b`).test(known), `server/mobile/portal/${e}: ${name} is not in actionNames (server/mobile/screen.ts): the built site would refuse it`);
  for (const d of ['app/admin', 'app/staff']) for (const e of readdirSync(path.join(WEB, d), { recursive: true })) {
    if (!/page\.tsx$/.test(e)) continue;
    for (const [, name] of readFileSync(path.join(WEB, d, e), 'utf8').matchAll(/<form\b[^>]*?\baction=\{(\w+)(?=\.bind|\})/g)) ok(new RegExp(`\\b${name}\\b`).test(known) && (name === 'signOut' || new RegExp(`^  ${name}: `, 'm').test(fns)), `web/src/${d}/${e}: the form of ${name} does nothing in the app: add it to actionNames in server/mobile/screen.ts and to FORMS in server/mobile/portal/fns-common.ts`);
  }
}
const seen = new Set();
const shared = (file, from) => {
  if (seen.has(file)) return; seen.add(file);
  if (!existsSync(file)) { ok(false, `${from} imports ${path.relative(WEB, file)}, which does not exist`); return; }
  const text = readFileSync(file, 'utf8');
  // a file loaded later (await import) is in the app's bundle too, so the same rule holds for it
  for (const [, spec] of text.matchAll(/\bawait import\('([^']+)'\)/g)) {
    if (spec.startsWith('.')) shared(path.resolve(path.dirname(file), spec), path.relative(WEB, file));
    else ok(APP_PACKAGES.has(spec), `web/src/${path.relative(WEB, file)} is shared with the app but loads '${spec}'`);
  }
  for (const m of text.matchAll(/^(?:import|export)(?!\s+type\b)[^;'"]*?from\s+'([^']+)'/gm)) {
    const spec = m[1];
    if (spec.startsWith('.')) shared(path.resolve(path.dirname(file), spec), path.relative(WEB, file));
    else ok(spec === 'react' || APP_PACKAGES.has(spec), `web/src/${path.relative(WEB, file)} is shared with the app but imports '${spec}'`);
  }
};
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []));
for (const f of [...walk(path.join(APP, 'src')), ...walk(path.join(APP, 'app'))]) {
  for (const m of readFileSync(f, 'utf8').matchAll(/^(?:import|export)(?!\s+type\b)[^;'"]*?from\s+'(\.[^']*web\/src\/[^']+)'/gm)) shared(path.resolve(path.dirname(f), m[1]), path.relative(APP, f));
}

// REQ-1438: a part of the page handed to a website client component (approve={<ApproveStep/>}) reaches its app counterpart as
// that prop, already drawn, and never as its children. The counterpart declares it as ReactNode and draws it: four that did
// not lost a part of their page without a word (Approve on an owner's application did nothing, Dec 26).
const clientFiles = walk(path.join(APP, 'src/ui/clients')).map((f) => readFileSync(f, 'utf8'));
for (const [, file, name, own] of clientFiles.join('\n').matchAll(/'((?:features|components)\/[^'#]+)#(\w+)':\s*(\w+)/g)) {
  const site = path.join(WEB, file);
  const sig = existsSync(site) && new RegExp(`export function ${name}\\b[\\s\\S]*?\\}\\) \\{`).exec(readFileSync(site, 'utf8'))?.[0].split(/\nexport /)[0];
  if (!sig) continue;
  const parts = [...sig.matchAll(/(\w+)\??: (?:React\.)?ReactNode/g)].map((m) => m[1]).filter((k) => k !== 'children');
  const code = clientFiles.find((c) => new RegExp(`export (?:const|function) ${own}\\b`).test(c)) ?? '';
  for (const k of parts) ok(new RegExp(`\\b${k}\\??: ReactNode`).test(code), `${file}#${name} is given "${k}" as a part of the page: its app counterpart ${own} must declare it as ReactNode and draw it`);
}

// REQ-1323: a sheet or dialog comes from ui/modal.tsx: it holds the page behind it still (a drag in it refreshed that page and
// closed it) and keeps out of the iPhone Duo's side strip. The page's width comes from ui/layout.tsx useWindow, less that strip.
for (const f of [...walk(path.join(APP, 'src')), ...walk(path.join(APP, 'app'))]) {
  const rel = path.relative(APP, f); const src = readFileSync(f, 'utf8');
  const rn = [...src.matchAll(/^import \{([^}]*)\} from 'react-native';/gm)].map((m) => m[1]).join(',');
  ok(rel === 'src/ui/modal.tsx' || !/(^|[\s,])Modal\b/.test(rn), `${rel} takes Modal from react-native: use @/ui/modal`);
  if (rel === 'src/ui/modal.tsx') ok(/supportedOrientations=\{TURNS\}/.test(src) && /TURNS[^\n]*'landscape'/.test(src), 'src/ui/modal.tsx: every dialog turns with the phone (upright only is what React Native does by itself, and it froze a booking page)');
  ok(!/flexBasis: [^,}\n]*%'/.test(src), `${rel}: flexBasis in % stays as it was when the row gets another width (an opened iPhone Duo): use width in %`);
  ok(!/width: `\$\{ ?100 \/ \w+ ?\}%/.test(src), `${rel}: a column of 100 / n % can be a hair wider than its row and wrap (a calendar's Saturday did): use WEEKDAY or 99.9 / n`);
  ok(!/<PullActions[^>]*\bdark=\{[\s\S]*?list=\{\(pl\) => \(\s*<ScrollView/.test(src), `${rel}: a page with a dark top puts its own list in <PageScroll>: else the iPhone lays a grey veil over the dark (iOS 27)`);
  ok(!/renderScrollComponent[:=][^\n]*=> ?<\w+[^>]*[^/]>/.test(src), `${rel}: renderScrollComponent must return one self-closing component that takes the rows and the ref (GlideScroll in screen/pull-actions.tsx): a list hands them to that element, and with a wrapper there it does not scroll`);
  ok(rel === 'src/ui/keyboard.tsx' || !/(^|[\s,])KeyboardAvoidingView\b/.test(rn), `${rel} takes KeyboardAvoidingView from react-native: use @/ui/keyboard (its own keeps the place of a keyboard that is gone)`);
  ok(!/^import (?!type)[^;]*from '@azzapp\/react-native-skia-video'/m.test(src), `${rel}: the video recorder starts itself as it is read and stopped ten pages on Android: ask for it when a video is made (marketing/ShortVideo.tsx)`);
  // with a box only at one width, turning the phone or opening a Duo builds the page anew and what was typed is gone (Jan 2)
  ok(!/\?\s*\(?<([A-Z][\w.]*)[^>]*>\{(children|footer)\}<\/\1>\)?\s*:\s*\2\b/.test(src), `${rel}: keep the same box round {children} and change only its style, or a turned phone loses what was typed`);
  ok(!/SafeAreaView[^']*from 'react-native-safe-area-context'/.test(src), `${rel} takes SafeAreaView from the library: use @/ui/safe`);
  ok(['src/ui/layout.tsx', 'src/ui/loader.tsx'].includes(rel) || !/\{[^}]*\bwidth\b[^}]*\} = useWindowDimensions\(|useWindowDimensions\(\)\.width|Dimensions\.get\('window'\)\.width/.test(src), `${rel} reads the window's width from react-native: use useWindow of @/ui/layout`);
}

// REQ-1323: on an iPhone './x' in x.ios.tsx is that file itself, so what it takes from there is undefined and every screen
// fails, which neither the types nor the web preview show (Dec 25). What both need stands in a third file.
for (const f of [...walk(path.join(APP, 'src')), ...walk(path.join(APP, 'app'))]) {
  const own = /^(.*)\.(ios|android|native|web)\.tsx?$/.exec(f);
  if (!own) continue;
  for (const m of readFileSync(f, 'utf8').matchAll(/from\s+'((?:\.|@\/)[^']*)'/g)) {
    const at = m[1].startsWith('@/') ? path.join(APP, 'src', m[1].slice(2)) : path.resolve(path.dirname(f), m[1]);
    ok(at !== own[1], `${path.relative(APP, f)} imports itself: '${m[1]}' is this file on that phone`);
  }
}

// REQ-844: the app's portal pages wear the site's CSS (scripts/css-native.mjs); a changed style sheet needs the table made again
try { execFileSync(process.execPath, [path.join(APP, 'scripts/css-native.mjs'), '--check'], { stdio: 'pipe' }); }
catch (e) { problems.push(String(e.stderr || e.message).trim()); }

if (problems.length) { console.error(`check-app: ${problems.length} problem(s)\n- ${problems.join('\n- ')}`); process.exit(1); }
console.log(`check-app: ok (${cfg.name} ${cfg.version}, ${ID}, Expo SDK ${cfg.sdkVersion})`);
