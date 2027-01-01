#!/usr/bin/env node
// REQ-1529 (the owner, Jan 1: "a lot of alerts that I click on and it just doesn't go anywhere in the app"): a finger taps real alerts
// on the iPhone Simulator, for each portal: with the app open, with it behind, and with it closed. The alert has the shape the
// site sends through Firebase (web/src/lib/push/fcm.ts). It passes when the screen of that exact booking, job, conversation or car
// is in front. Local seeded people only. Run by apps-native.yml (platform sim-taps, and at the start of sim-tour).
//   DATABASE_URL=postgresql://postgres@127.0.0.1:54322/<db> node scripts/sim-taps.mjs --udid <simulator> --out build/tour
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { finger } from './fingers.mjs';
import { account, PW, sql } from './local-people.mjs';
import { sim, sleep } from './sim-app.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const udid = arg('udid'); const out = arg('out', 'build/tour'); const APP = 'ca.carmacars.app'; const PORT = 4605;
mkdirSync(out, { recursive: true });
const say = (t) => { console.log(t); appendFileSync(`${out}/taps.txt`, `${t}\n`); };
const bad = []; let checks = 0;

// what each person's alert is about: the page it names, and what only that page shows
const mail = {}; for (const who of ['admin', 'field', 'renter', 'owner']) mail[who] = await account(who);
const idOf = async (who) => (await sql`select id from users where email = ${mail[who]}`)[0].id;
const [b] = await sql`select b.id, b.booking_number as n, b.renter_id, b.vehicle_id from bookings b join renters r on r.id = b.renter_id where r.user_id = ${await idOf('renter')} order by b.booking_number desc limit 1`;
const [job] = await sql`insert into field_jobs (kind, booking_id, vehicle_id, assigned_to, scheduled_at) values ('other', ${b.id}, ${b.vehicle_id}, ${await idOf('field')}, now() + interval '3 hours') returning id`;
await sql`insert into messages (direction, channel, body, renter_id, booking_id, status) values ('inbound', 'sms', 'Is there a phone holder in the car?', ${b.renter_id}, ${b.id}, 'received')`;
const [car] = await sql`select v.id, v.model from vehicles v join owners o on o.id = v.owner_id where o.user_id = ${await idOf('owner')} order by v.created_at, v.id limit 1`;
const ALERTS = {
  admin: [{ url: `/admin/bookings/${b.n}`, has: b.n }, { url: `/admin/messages?c=r:${b.renter_id}`, id: 'msg-log' }],
  field: [{ url: `/staff/field/jobs/${job.id}`, has: b.n }],
  renter: [{ url: `/account/bookings/${b.n}`, has: b.n }],
  owner: [{ url: `/owner/vehicles/${car.id}`, has: car.model }]
};

// the app asks what to do next (src/ui/tour.ts): it is sent back to More before each alert
let waiting = null; let told = null; let holding;
createServer((req, res) => {
  let t = ''; req.on('data', (d) => { t += d; }); req.on('end', () => {
    waiting = res; clearTimeout(holding); holding = setTimeout(() => { if (waiting === res) { waiting = null; res.end('{"hold":true}'); } }, 15000);
    if (told) { const f = told; told = null; f(JSON.parse(t || '{}').note); }
  });
}).listen(PORT).unref();
const heard = (ms) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error(`the app said nothing for ${ms / 1000} s`)), ms); told = (n) => { clearTimeout(t); ok(n); }; });
async function open(page) {
  for (let i = 0; !waiting && i < 300; i++) await sleep(100);
  const res = waiting; waiting = null; clearTimeout(holding); if (!res) throw new Error('the app does not ask any more');
  const p = heard(60000); res.end(JSON.stringify({ path: page })); return p;
}
const hand = await finger('phone', udid);
sim('privacy', udid, 'grant', 'location', APP);
async function begin(who) {
  const first = heard(90000); waiting = null;
  await hand.start({ url: `http://localhost:${PORT}`, email: mail[who], password: PW, more: ['-tourAlerts', '1'] });
  const note = await first; if (note !== 'signed in') throw new Error(`${who}: ${note}`);
  await sleep(1500); await hand.allow();
}
const shows = async (a) => { for (let i = 0; i < 8; i++) { if (a.id ? await hand.seen(a.id) : await hand.there(a.has)) return true; await sleep(1500); } return false; };
let n = 0;
async function tap(who, a, how) {
  const title = `Sample alert ${++n}`; const name = `${out}/tap-${String(n).padStart(2, '0')}-${who}-${how}`; checks++;
  try {
    await open('app:/more');
    if (await (a.id ? hand.seen(a.id) : hand.there(a.has))) throw new Error('the screen before the alert already shows it, so this check says nothing');
    if (how !== 'open') await hand.home();
    if (how === 'closed') sim('terminate', udid, APP);
    await sleep(1500);
    const data = { url: a.url, tag: `t${n}`, code: 'sample' }; const file = path.join(tmpdir(), `tap-${n}.json`);
    writeFileSync(file, JSON.stringify({ aps: { alert: { title, body: 'A test on a Simulator' }, sound: 'default', 'content-available': 1, category: 'cc' }, body: data, ...data, 'gcm.message_id': `sample-${n}` }));
    const banner = hand.banner(title, `${name}-alert.jpg`); await sleep(1000); sim('push', udid, APP, file);
    if (!(await banner)) throw new Error('the alert did not show');
    const ok = await shows(a); await hand.shot(`${name}.jpg`);
    if (!ok) throw new Error(`tapped, but ${a.url} is not in front`);
    say(`ok    ${who}, app ${how}: ${a.url}`);
  } catch (e) { bad.push(`${who} ${how} ${a.url}`); say(`FAIL  ${who}, app ${how}: ${a.url}: ${e.message}`); await hand.shot(`${name}-fail.jpg`).catch(() => {}); }
}
for (const [who, alerts] of Object.entries(ALERTS)) {
  // a closed app starts again without the script, so that one is each person's last
  for (const a of alerts) try { await begin(who); for (const how of ['open', 'behind', 'closed']) await tap(who, a, how); } catch (e) { bad.push(`${who} ${a.url}`); say(`FAIL  ${who}: ${e.message}`); }
}
await hand.stop(); await sql.end();
say(bad.length ? `ALERT TAPS: ${bad.length} of ${checks} failed` : `ALERT TAPS PASSED (${checks})`);
process.exit(bad.length || !checks ? 1 : 0);
