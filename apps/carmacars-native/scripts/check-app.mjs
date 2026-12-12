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
// r48 (3350) the live map: background location (staff on shift or on a job) says why, runs as a location foreground service, never off duty
ok((plist.UIBackgroundModes ?? []).includes('location'), 'iOS background mode: location (the live map)');
ok(/never taken off duty/i.test(plist.NSLocationAlwaysAndWhenInUseUsageDescription ?? ''), 'the Always location text says it is never taken off duty');
for (const p of ['ACCESS_BACKGROUND_LOCATION', 'FOREGROUND_SERVICE_LOCATION']) ok((cfg.android?.permissions ?? []).some((x) => x.endsWith(p)), `Android ${p} (the live map)`);
ok(!blocked.some((p) => p.endsWith('ACCESS_BACKGROUND_LOCATION')), 'ACCESS_BACKGROUND_LOCATION is not blocked (the live map needs it)');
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

// REQ-844: a website file the app imports (src -> web/src) imports nothing but other such files, react and packages the
// app itself lists (pdf-lib for the registry form filler): metro bundles it with the app's packages only, so an '@/' path
// or a web-only package there breaks the build on the phone.
const APP_PACKAGES = new Set(Object.keys(JSON.parse(readFileSync(path.join(APP, 'package.json'), 'utf8')).dependencies ?? {}));
const WEB = path.resolve(APP, '../../web/src');
const seen = new Set();
const shared = (file, from) => {
  if (seen.has(file)) return; seen.add(file);
  if (!existsSync(file)) { ok(false, `${from} imports ${path.relative(WEB, file)}, which does not exist`); return; }
  for (const m of readFileSync(file, 'utf8').matchAll(/^(?:import|export)(?!\s+type\b)[^;'"]*?from\s+'([^']+)'/gm)) {
    const spec = m[1];
    if (spec.startsWith('.')) shared(path.resolve(path.dirname(file), spec), path.relative(WEB, file));
    else ok(spec === 'react' || APP_PACKAGES.has(spec), `web/src/${path.relative(WEB, file)} is shared with the app but imports '${spec}'`);
  }
};
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []));
for (const f of [...walk(path.join(APP, 'src')), ...walk(path.join(APP, 'app'))]) {
  for (const m of readFileSync(f, 'utf8').matchAll(/^(?:import|export)(?!\s+type\b)[^;'"]*?from\s+'(\.[^']*web\/src\/[^']+)'/gm)) shared(path.resolve(path.dirname(f), m[1]), path.relative(APP, f));
}

// REQ-844: the app's portal pages wear the site's CSS (scripts/css-native.mjs); a changed style sheet needs the table made again
try { execFileSync(process.execPath, [path.join(APP, 'scripts/css-native.mjs'), '--check'], { stdio: 'pipe' }); }
catch (e) { problems.push(String(e.stderr || e.message).trim()); }

if (problems.length) { console.error(`check-app: ${problems.length} problem(s)\n- ${problems.join('\n- ')}`); process.exit(1); }
console.log(`check-app: ok (${cfg.name} ${cfg.version}, ${ID}, Expo SDK ${cfg.sdkVersion})`);
