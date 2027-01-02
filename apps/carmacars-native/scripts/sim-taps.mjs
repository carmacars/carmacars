#!/usr/bin/env node
// REQ-1529 (the owner, Jan 1: "a lot of alerts that I click on and it just doesn't go anywhere in the app"): a finger taps real alerts
// on the iPhone Simulator, for each portal: with the app open, with it behind, and with it closed. The alert has the shape the
// site sends through Firebase (web/src/lib/push/fcm.ts). It passes when the screen of that exact booking, job, conversation or car
// is in front. Local seeded people only. Run by apps-native.yml (platform sim-taps).
//   node scripts/sim-taps.mjs --udid <simulator> --answers build/answers --out build/tour
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { replay } from './answers.mjs';
import { finger } from './fingers.mjs';
import { sim, sleep } from './sim-app.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const udid = arg('udid'); const out = arg('out', 'build/tour'); const APP = 'ca.carmacars.app'; const PORT = 4605;
mkdirSync(out, { recursive: true });
const say = (t) => { console.log(t); appendFileSync(`${out}/taps.txt`, `${t}\n`); };
const bad = []; let checks = 0;

// what each person's alert is about (tap-alerts.mjs) and the site's kept answers: a Mac with the site, its database and a Simulator
// on it stood still for half an hour, twice (Dec 23, Jan 1)
const dir = arg('answers', 'build/answers'); const people = JSON.parse(readFileSync(`${dir}/alerts.json`, 'utf8'));
await replay({ dir, port: 3000 });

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
async function begin({ who, email }) {
  const first = heard(90000); waiting = null;
  await hand.start({ url: `http://localhost:${PORT}`, email, password: 'local', more: ['-tourAlerts', '1'] });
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
    const send = async () => { const banner = hand.banner(title, `${name}-alert.jpg`); await sleep(1000); sim('push', udid, APP, file); return banner; };
    let tapped = await send(); if (!tapped) throw new Error('the alert did not show');
    let ok = await shows(a);
    // the Mac stood still and the finger came down after the alert had gone (Jan 1, field): that was no tap, so it is shown again, once
    if (!ok && tapped === 'late') { say(`late  ${who}, app ${how}: the Mac stalled, the alert is shown again`); tapped = await send(); ok = tapped && (await shows(a)); }
    await hand.shot(`${name}.jpg`);
    if (!ok) throw new Error(`tapped, but ${a.url} is not in front`);
    say(`ok    ${who}, app ${how}: ${a.url}`);
  } catch (e) { bad.push(`${who} ${how} ${a.url}`); say(`FAIL  ${who}, app ${how}: ${a.url}: ${e.message}`); await hand.shot(`${name}-fail.jpg`).catch(() => {}); }
}
for (const p of people) {
  const { who, alerts } = p;
  // a closed app starts again without the script, so that one is each person's last
  for (const a of alerts) try { await begin(p); for (const how of ['open', 'behind', 'closed']) await tap(who, a, how); } catch (e) { bad.push(`${who} ${a.url}`); say(`FAIL  ${who}: ${e.message}`); }
}
await hand.stop();
say(bad.length ? `ALERT TAPS: ${bad.length} of ${checks} failed` : `ALERT TAPS PASSED (${checks})`);
process.exit(bad.length || !checks ? 1 : 0);
