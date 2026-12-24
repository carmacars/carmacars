#!/usr/bin/env node
// REQ-1123: the widget and the Live Activity seen with data on the iPhone Simulator (Abbas Dec 23: the widgets still said
// "Sign in" and the Lock Screen showed an empty black box). The real app signs in as a test Admin (saved answers, no site needed) with a check-in two
// hours from now, then scripts/widget-check (an Xcode UI test) adds the widget to the Home and Lock Screen and takes pictures.
// It fails when a widget says "Sign in" or has no figure. Run by apps-native.yml (platform sim-widgets, sim-widgets.sh).
//   node scripts/sim-widgets.mjs --udid <simulator> --out build/tour --name after
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const udid = arg('udid'); const name = arg('name', 'after'); const out = path.resolve(arg('out', 'build/tour')); const PORT = 4602; const APP = 'ca.carmacars.app';
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
// what the app reads: the saved answers of a local test Admin, with the check-in moved to two hours from now
const API = JSON.parse(readFileSync(path.join(import.meta.dirname, 'widget-check/api.json'), 'utf8'));
const until = new Date(Date.now() + 2 * 3600_000).toISOString();
for (const x of [API['GET /glance'].data.work, API['GET /glance'].data.cards[1]]) x.until = until;
const site = createServer((req, res) => {
  const a = API[`${req.method} ${new URL(req.url, 'http://x').pathname.replace('/api/m/v1', '')}`];
  res.writeHead(a ? 200 : 404, { 'content-type': 'application/json' }); res.end(JSON.stringify(a ?? { ok: false, code: 'not_found', message: 'Not in this check.' }));
}).listen(3000);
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
site.close();
const text = `${t.stdout}\n${t.stderr}`;
console.log(text.split('\n').filter((l) => /SEEN|error:|Test Case|\*\* TEST/.test(l)).join('\n'));
if (note !== 'signed in') { console.log('::error::the app did not sign in'); process.exit(1); }
process.exit(t.status ?? 1);
