#!/usr/bin/env node
// REQ-1123: the widget and the Live Activity seen with data on the iPhone Simulator (owner Dec 23: the widgets still said
// "Sign in" and the Lock Screen showed an empty black box). The real app signs in as a test Admin (saved answers, no site needed), then
// scripts/widget-check (an Xcode UI test) adds the widget to the Home Screen and takes pictures; a staff member with a check-in two
// hours from now gets the Live Activity on the Lock Screen (--only lock: just that; --only cards: every card of the Dynamic Island, REQ-1364). It fails when a widget says "Sign in" or has
// no figure, or the Live Activity has no words. Run by apps-native.yml (platform sim-widgets, sim-widgets.sh).
//   node scripts/sim-widgets.mjs --udid <simulator> --out build/tour --name after
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { CARDS, show, site, upload } from './widget-site.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const udid = arg('udid'); const name = arg('name', 'after'); const out = path.resolve(arg('out', 'build/tour')); const PORT = 4602; const APP = 'ca.carmacars.app';
mkdirSync(out, { recursive: true });
const lockOnly = arg('only') === 'lock';
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
if (lockOnly) show('staff');
let note = null;
const server = createServer((req, res) => { let t = ''; req.on('data', (d) => { t += d; }); req.on('end', () => { note = JSON.parse(t || '{}').note ?? ''; res.setHeader('content-type', 'application/json'); res.end('{"done":true}'); }); }).listen(PORT);
spawnSync('xcrun', ['simctl', 'privacy', udid, 'grant', 'location', APP], { stdio: 'ignore' });
spawnSync('xcrun', ['simctl', 'launch', '--terminate-running-process', udid, APP, '-tourUrl', `http://localhost:${PORT}`, '-tourEmail', 'widget.admin@example.test', '-tourPassword', 'local', '-tourUpload', '1'], { stdio: 'inherit' });
for (let i = 0; i < 600 && note === null; i++) await sleep(1000); // a busy GitHub Mac needs minutes (Dec 24: load 321)
console.log(`the app: ${note ?? 'no answer in 10 minutes'}`);
console.log(`UPLOAD ${upload.text}\nUPLOAD licence picture ${upload.put}`);
if (upload.bytes) writeFileSync(`${out}/${name}-0-upload.jpg`, upload.bytes);
// the glance read and the hand-over to the widget
await sleep(20000);
server.close();
spawnSync('xcrun', ['simctl', 'io', udid, 'screenshot', '--type=png', `${out}/${name}-0-app.png`], { stdio: 'ignore' });
const project = ['-project', 'WidgetCheck.xcodeproj', '-scheme', 'WidgetCheck', '-destination', `id=${udid}`, '-derivedDataPath', '../../build/widget-check'];
let text = ''; let failed = !upload.ok();
const check = (tests, who = '', { expect = '', step = '', want = '', built = !!who } = {}) => {
  const t = spawnSync('xcodebuild', [built ? 'test-without-building' : 'test', ...project, ...tests.map((x) => `-only-testing:WidgetCheck/WidgetCheck/${x}`), 'CODE_SIGN_IDENTITY=-'],
    { cwd: path.join(import.meta.dirname, 'widget-check'), encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, TEST_RUNNER_OUT: out, TEST_RUNNER_NAME: name, ...(who ? { TEST_RUNNER_WHO: who, ...(expect ? { TEST_RUNNER_EXPECT: expect } : {}) } : {}), TEST_RUNNER_STEP: step, TEST_RUNNER_WANT: want } });
  text += `${t.stdout}\n${t.stderr}`; if (t.status !== 0) failed = true;
};
// the app started again for this person, with its test switches, then closed
const start = async (who, ...flags) => {
  show(who);
  spawnSync('xcrun', ['simctl', 'launch', '--terminate-running-process', udid, APP, ...flags], { stdio: 'ignore' });
  await sleep(25000);
  spawnSync('xcrun', ['simctl', 'terminate', udid, APP], { stdio: 'ignore' });
  await sleep(4000);
};
if (lockOnly) {
  check(['test2LockScreen']);
  // the owner, Dec 24: he opened the app and the box stayed. An activity that iOS ended is left on the Lock Screen; the app before
  // 1.0.36 does not take it away (box), this one does (none)
  await start('none'); await start('staff', '-endsAtOnce', '1');
  check(['test5Leftover'], 'staff', { step: '8-left-behind', want: 'box' });
  await start('none', '-keepLeftover', '1');
  check(['test5Leftover'], 'none', { step: '8-opened-before-1.0.36', want: 'box' });
  await start('none');
  check(['test5Leftover'], 'none', { step: '8-opened-now', want: 'none' });
} else if (arg('only') === 'cards') {
  for (const [who, [expect]] of Object.entries(CARDS)) {
    show(`card-${who}`);
    spawnSync('xcrun', ['simctl', 'launch', '--terminate-running-process', udid, APP], { stdio: 'ignore' });
    await sleep(20000);
    check(['test5Card'], who, { expect, built: who !== 'late' });
  }
} else {
  check(['test1HomeScreen']);
  // the same widgets for everyone else: the app reads the new answer, closes, and the Home Screen is in front
  for (const who of ['staff', 'sales', 'owner', 'renter']) {
    show(who);
    spawnSync('xcrun', ['simctl', 'launch', '--terminate-running-process', udid, APP], { stdio: 'ignore' });
    await sleep(25000);
    spawnSync('xcrun', ['simctl', 'terminate', udid, APP], { stdio: 'ignore' });
    await sleep(8000);
    check(who === 'staff' ? ['test4HomePage', 'test2LockScreen', 'test3LockScreenWidget'] : ['test4HomePage'], who);
  }
  // REQ-1369: the same widgets on a dark phone, then on a tinted Home Screen (StandBy needs a phone on a charger: no Simulator has it)
  const mode = async (m) => { spawnSync('xcrun', ['simctl', 'ui', udid, 'appearance', m], { stdio: 'ignore' }); await sleep(8000); };
  await mode('dark'); check(['test4HomePage'], 'renter-dark');
  await start('admin'); check(['test4HomePage'], 'admin-dark');
  await mode('light'); check(['test6Tinted'], 'admin-tinted');
}
site.close();
console.log(text.split('\n').filter((l) => /SEEN|error:|Test Case|\*\* TEST/.test(l)).join('\n'));
if (!upload.ok()) console.log('::error::no photo arrived from the app (UPLOAD line above)');
if (!note?.startsWith('signed in')) { console.log('::error::the app did not sign in'); process.exit(1); }
process.exit(failed ? 1 : 0);
