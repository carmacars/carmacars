#!/usr/bin/env node
// REQ-1123: the widget and the Live Activity seen with data on the iPhone Simulator (Abbas Dec 23: the widgets still said
// "Sign in" and the Lock Screen showed an empty black box). The real app signs in as a test Admin (saved answers, no site needed) with a check-in two
// hours from now, then scripts/widget-check (an Xcode UI test) adds the widget to the Home and Lock Screen and takes pictures.
// It fails when a widget says "Sign in" or has no figure. Run by apps-native.yml (platform sim-widgets, sim-widgets.sh).
//   node scripts/sim-widgets.mjs --udid <simulator> --out build/tour --name after
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { show, site } from './widget-site.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const udid = arg('udid'); const name = arg('name', 'after'); const out = path.resolve(arg('out', 'build/tour')); const PORT = 4602; const APP = 'ca.carmacars.app';
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
let note = null;
const server = createServer((req, res) => { let t = ''; req.on('data', (d) => { t += d; }); req.on('end', () => { note = JSON.parse(t || '{}').note ?? ''; res.setHeader('content-type', 'application/json'); res.end('{"done":true}'); }); }).listen(PORT);
spawnSync('xcrun', ['simctl', 'privacy', udid, 'grant', 'location', APP], { stdio: 'ignore' });
spawnSync('xcrun', ['simctl', 'launch', '--terminate-running-process', udid, APP, '-tourUrl', `http://localhost:${PORT}`, '-tourEmail', 'widget.admin@example.test', '-tourPassword', 'local'], { stdio: 'inherit' });
for (let i = 0; i < 180 && note === null; i++) await sleep(1000);
console.log(`the app: ${note ?? 'no answer in 3 minutes'}`);
// the glance read and the hand-over to the widget
await sleep(20000);
server.close();
spawnSync('xcrun', ['simctl', 'io', udid, 'screenshot', '--type=png', `${out}/${name}-0-app.png`], { stdio: 'ignore' });
const t = spawnSync('xcodebuild', ['test', '-project', 'WidgetCheck.xcodeproj', '-scheme', 'WidgetCheck', '-destination', `id=${udid}`, '-derivedDataPath', '../../build/widget-check', 'CODE_SIGN_IDENTITY=-'],
  { cwd: path.join(import.meta.dirname, 'widget-check'), encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, TEST_RUNNER_OUT: out, TEST_RUNNER_NAME: name } });
// the same widgets for everyone else: the app reads the new answer, closes, and the Home Screen is in front
for (const who of ['staff', 'sales', 'owner', 'renter']) {
  show(who);
  spawnSync('xcrun', ['simctl', 'launch', '--terminate-running-process', udid, APP], { stdio: 'ignore' });
  await sleep(25000);
  spawnSync('xcrun', ['simctl', 'terminate', udid, APP], { stdio: 'ignore' });
  await sleep(8000);
  spawnSync('xcodebuild', ['test-without-building', '-project', 'WidgetCheck.xcodeproj', '-scheme', 'WidgetCheck', '-destination', `id=${udid}`, '-derivedDataPath', '../../build/widget-check', '-only-testing:WidgetCheck/WidgetCheck/test4HomePage'],
    { cwd: path.join(import.meta.dirname, 'widget-check'), stdio: 'ignore', env: { ...process.env, TEST_RUNNER_OUT: out, TEST_RUNNER_NAME: name, TEST_RUNNER_WHO: who } });
}
site.close();
const text = `${t.stdout}\n${t.stderr}`;
console.log(text.split('\n').filter((l) => /SEEN|error:|Test Case|\*\* TEST/.test(l)).join('\n'));
if (note !== 'signed in') { console.log('::error::the app did not sign in'); process.exit(1); }
process.exit(t.status ?? 1);
