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
import { glanceView } from '../../../web/src/features/glance/model.ts';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const udid = arg('udid'); const name = arg('name', 'after'); const out = path.resolve(arg('out', 'build/tour')); const PORT = 4602; const APP = 'ca.carmacars.app';
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
// what the app reads: the saved answers of a local test Admin, with the check-in moved to two hours from now
const API = JSON.parse(readFileSync(path.join(import.meta.dirname, 'widget-check/api.json'), 'utf8'));
// the glance itself is made by the site's own code from invented bookings, one per kind of person
const at = (h) => new Date(Date.now() + h * 3600_000).toISOString();
const R = { admin: false, staff: false, owner: false, renter: false };
const hand = (booking_number, kind, h, vehicle, late = false) => ({ booking_number, kind, at: at(h), vehicle, late });
const hands = [hand('S-00021', 'return', -3, '2022 Honda Civic Touring', true), hand('S-00024', 'pickup', 2, '2022 Chrysler Pacifica Touring L'), hand('S-00025', 'return', 4, '2021 Ram 1500 Sport'), hand('S-00027', 'pickup', 6, '2023 Mercedes-Benz GLE 450')];
const base = { need: 9, handovers: hands, trip: null, earned: null };
const people = {
  admin: { ...base, roles: { ...R, admin: true }, dash: { requests: [{}, {}, {}], late: [1], fleet: { by_status: { on_rent: 23 } }, cash: { in_cents: 4_826_000 } }, paid: [64, 215, 410, 0, 90, 340, 120].map((d, i) => ({ at: at(-24 * i), cents: d * 1000 })) },
  staff: { ...base, roles: { ...R, staff: true } },
  sales: { ...base, handovers: [], roles: { ...R, staff: true }, sales: { active: 4, open_pool: 12, month: { won: 7 } } },
  owner: { ...base, handovers: null, roles: { ...R, owner: true }, earned: { cents: 124_000, final: false }, carsOut: ['2021 Ram 1500 Sport', '2022 Honda Civic'], ownerCars: 5,
    ownerTrips: [{ booking_number: 'S-1', vehicle_name: '2021 Ram 1500 Sport', status: 'on_rent', pickup_at: at(-48), return_at: at(70) }, { booking_number: 'S-2', vehicle_name: '2023 Kia Carnival EX', status: 'confirmed', pickup_at: at(90), return_at: at(140) }] },
  renter: { ...base, handovers: null, roles: { ...R, renter: true }, trip: { number: 'S-00024', car: '2022 Honda Civic Touring', label: 'Return in', until: at(27) } },
};
const show = (who) => { API['GET /glance'] = { ok: true, data: glanceView({ now: new Date().toISOString(), ...people[who] }) }; };
show('admin');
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
