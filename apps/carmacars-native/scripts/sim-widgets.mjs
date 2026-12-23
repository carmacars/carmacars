#!/usr/bin/env node
// REQ-1123: the widget and the Live Activity seen with data on the iPhone Simulator (Abbas Dec 23: the widgets still said
// "Sign in" and the Lock Screen showed an empty black box). The real app signs in as a local test Admin with a check-in two
// hours from now, then scripts/widget-check (an Xcode UI test) adds the widget to the Home and Lock Screen and takes pictures.
// It fails when a widget says "Sign in" or has no figure. Run by apps-native.yml (platform sim-widgets, sim-widgets.sh).
//   node scripts/sim-widgets.mjs --udid <simulator> --out build/tour --name after
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { account, PW, sql } from './local-people.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const udid = arg('udid'); const name = arg('name', 'after'); const out = path.resolve(arg('out', 'build/tour')); const PORT = 4602; const APP = 'ca.carmacars.app';
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const email = await account('admin');
const [b] = await sql`update bookings set pickup_at = now() + interval '2 hours', return_at = return_at - pickup_at + now() + interval '2 hours', original_return_at = original_return_at - pickup_at + now() + interval '2 hours' where id = (select id from bookings where status = 'confirmed' order by pickup_at desc limit 1) returning booking_number`;
console.log(`check-in in two hours: ${b?.booking_number}`);
await sql.end();
if (arg('seed-only')) { console.log(email); process.exit(0); }
let note = null;
const server = createServer((req, res) => { let t = ''; req.on('data', (d) => { t += d; }); req.on('end', () => { note = JSON.parse(t || '{}').note ?? ''; res.setHeader('content-type', 'application/json'); res.end('{"done":true}'); }); }).listen(PORT);
spawnSync('xcrun', ['simctl', 'privacy', udid, 'grant', 'location', APP], { stdio: 'ignore' });
spawnSync('xcrun', ['simctl', 'launch', '--terminate-running-process', udid, APP, '-tourUrl', `http://localhost:${PORT}`, '-tourEmail', email, '-tourPassword', PW], { stdio: 'inherit' });
for (let i = 0; i < 180 && note === null; i++) await sleep(1000);
console.log(`the app: ${note ?? 'no answer in 3 minutes'}`);
// the glance read and the hand-over to the widget
await sleep(20000);
server.close();
spawnSync('xcrun', ['simctl', 'io', udid, 'screenshot', '--type=png', `${out}/${name}-0-app.png`], { stdio: 'ignore' });
const t = spawnSync('xcodebuild', ['test', '-project', 'WidgetCheck.xcodeproj', '-scheme', 'WidgetCheck', '-destination', `id=${udid}`, '-derivedDataPath', '../../build/widget-check', 'CODE_SIGN_IDENTITY=-'],
  { cwd: path.join(import.meta.dirname, 'widget-check'), encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, TEST_RUNNER_OUT: out, TEST_RUNNER_NAME: name } });
const text = `${t.stdout}\n${t.stderr}`;
console.log(text.split('\n').filter((l) => /SEEN|error:|Test Case|\*\* TEST/.test(l)).join('\n'));
if (note !== 'signed in') { console.log('::error::the app did not sign in'); process.exit(1); }
process.exit(t.status ?? 1);
