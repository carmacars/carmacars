#!/usr/bin/env node
// The walkthrough film of one portal: the real app on the iPhone Simulator goes through the plan of walk-plan.mjs with real
// touches. The site's answers are kept ones (answers.mjs), so the Mac runs only the Simulator. Writes <who>-NN.mov, a new part
// every 25 screens (a Mac that drops out loses one part), and events-<who>.jsonl with the time of every screen and press.
//   node scripts/sim-video.mjs --udid <simulator> --answers build/answers --who renter --out build/video --minutes 100   (--who admin@50-100: a part)
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { replay } from './answers.mjs';
import { carPhotos } from './film-photos.mjs';
import { finger } from './fingers.mjs';
import { crashSince, reports, sim, sleep } from './sim-app.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const udid = arg('udid'); const out = arg('out', 'build/video'); const dir = arg('answers', 'build/answers'); const [who, range = ''] = arg('who').split('@'); const PORT = 4604;
const until = Date.now() + Number(arg('minutes', '100')) * 60000;
mkdirSync(out, { recursive: true });
const plan = JSON.parse(readFileSync(`${dir}/plan.json`, 'utf8')).find((p) => p.who === who);
// admin@50-100: only those screens of the plan, one part of a long film
const [from, to] = range.split('-').map(Number); if (plan && range) plan.screens = plan.screens.slice(from, to || undefined);
if (!plan?.screens.length) { console.error(`no plan for ${who}`); process.exit(1); }
const say = (t) => { console.log(t); appendFileSync(`${out}/log.txt`, `${t}\n`); };
const event = (e) => appendFileSync(`${out}/events-${who}.jsonl`, `${JSON.stringify({ at: Date.now(), ...e })}\n`);
const { log } = await replay({ dir, port: 3000, photos: await carPhotos() });
const hand = await finger('phone', udid);
sim('privacy', udid, 'grant', 'location', 'ca.carmacars.app');
// a Simulator has no camera and iOS closes an app that opens it there: those buttons are shown, not pressed
sim('privacy', udid, 'revoke', 'camera', 'ca.carmacars.app'); const CAMERA = /take (a|the|it|your|another) ?(photo|picture|selfie|now)?|selfie|scan|camera/i;
// these leave the app for a file or another site, which the kept answers do not hold: the film showed an empty page
const AWAY = /\bpdf\b|\bcsv\b|print|connect google|open the (407|demo|deck|money board)|open as a person|^guide me|on carmacars\.ca/i;
// the rest is looked at once a screen: each look costs a slow Mac seconds
const OPENS = /voice|speak|photo|file|upload|allow|alerts|share|copy|calendar|export|import|choose|guide me|join/i;
/** what a press left on top (a question of iOS, a picker, the share sheet) is put away, or the app starts again: it covered every later screen */
const clear = async (all) => { const r = await hand.clear(all); if (!r.ok) throw new Error('something stayed on top'); return r.did; };

// the app asks what to do next (src/ui/tour.ts) and is told to ask again while the finger works
let waiting = null; let told = null; let holding;
createServer((req, res) => {
  let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => {
    waiting = res; clearTimeout(holding); holding = setTimeout(() => { if (waiting === res) { waiting = null; res.end('{"hold":true}'); } }, 20000);
    if (told) { const t = told; told = null; t(JSON.parse(b || '{}')); }
  });
}).listen(PORT);
let app = null;
const next = () => new Promise((r) => { told = r; });
async function answer(p) {
  let got; void p.then((v) => { got = v; });
  for (const t = Date.now(); !got;) { await sleep(100); if (!app.alive()) throw new Error('closed'); if (Date.now() - t > 90000) throw new Error('stuck for 90 s'); }
  return got;
}
async function tell(what) {
  for (let i = 0; !waiting && i < 300; i++) await sleep(100);
  const res = waiting; waiting = null; clearTimeout(holding); if (!res) throw new Error(app.alive() ? 'does not ask any more' : 'closed');
  const p = next(); res.end(JSON.stringify(what)); return answer(p);
}
const where = async () => (await tell({ where: true })).note?.replace(/^at /, '');

let film = null; let part = 0;
async function filmOn() {
  const file = `${who}-${String(++part).padStart(2, '0')}.mov`;
  film = spawn('xcrun', ['simctl', 'io', udid, 'recordVideo', '--codec=h264', '--force', `${out}/${file}`], { stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((r) => { const on = (d) => { if (/Recording started/.test(String(d))) r(); }; film.stdout.on('data', on); film.stderr.on('data', on); setTimeout(r, 20000); });
  event({ film: file });
}
async function filmOff() { if (!film) return; const f = film; film = null; const end = new Promise((r) => { f.on('exit', r); setTimeout(r, 90000); }); f.kill('SIGINT'); await end; }

async function begin() {
  const first = next(); app = await hand.start({ url: `http://localhost:${PORT}`, email: plan.email, password: PW }); const { note } = await answer(first); await hand.allow();
  say(`${who}: ${note}`); if (plan.email && note !== 'signed in') throw new Error(note);
}
const PW = 'correct horse battery staple';
async function press(c, kind) { const r = await hand.pressAt({ label: c }); if (r.ok) event({ at: r.at, x: r.x, y: r.y, label: c, kind }); return r.ok; }
/** scrolls until a button is on the screen */
async function reach(label, { w, h }, end) {
  for (let i = 0; i < 9 && Date.now() < end; i++) {
    const f = await hand.place(label); if (!f.ok) return false;
    if (f.y > 120 && f.y < h - 110) return true;
    const by = Math.max(-h * 0.5, Math.min(h * 0.5, f.y - h * 0.45)); event({ kind: 'scroll' });
    await hand.swipe(w * 0.5, h * 0.5 + by / 2, w * 0.5, h * 0.5 - by / 2); await sleep(600);
  }
  return false;
}
/** one screen: its buttons, then down to the end and back up */
async function show(s, size) {
  await clear(true);
  if ((await tell({ path: `app:${s.path}` })).note !== 'shown') throw new Error('not shown');
  event({ shown: s.path }); await sleep(1500); const at = await where(); let missed = 0; const end = Date.now() + 120000; // a long page takes the finger minutes to search
  for (const p of s.presses) {
    if (CAMERA.test(p.label) || AWAY.test(p.label)) continue;
    if (Date.now() > end || !await reach(p.label, size, end) || !await press(p.label, 'press')) { missed++; continue; }
    await sleep(1300);
    if (p.close) { if (!await press(p.close, 'close')) { event({ kind: 'would not close', label: p.label }); throw new Error(`"${p.label}" would not close`); } await sleep(600); } else if (OPENS.test(p.label)) await clear();
    if (await where() !== at) await tell({ path: `app:${s.path}` });
  }
  if (missed) say(`  ${s.path}: ${missed} of ${s.presses.length} buttons not found on the phone`);
  for (let i = 0; i < Math.min(8, s.pages ?? 0); i++) { event({ kind: 'scroll' }); await hand.swipe(size.w * 0.5, size.h * 0.76, size.w * 0.5, size.h * 0.22); await sleep(700); }
}
let starts = 0; let going = false; let done = 0; const crashes = [];
await filmOn(); let size; // the finger answers only once the app runs
for (let i = 0; i < plan.screens.length && Date.now() < until && starts < 40;) {
  const s = plan.screens[i]; const before = new Set(reports());
  try {
    if (!going) { starts++; await begin(); size ??= await hand.size(); going = true; }
    say(`${new Date().toISOString().slice(11, 19)} ${who} ${i + 1}/${plan.screens.length} ${s.path}`); await show(s, size); done++;
    if (!app.alive()) throw new Error('closed');
  } catch (e) { await sleep(2000); const c = { path: s.path, what: String(e.message), ...(app?.alive() ? {} : crashSince(before)) }; crashes.push(c); say(`PROBLEM ${JSON.stringify(c)}`); going = false; }
  i++; if (i % 25 === 0) { await filmOff(); await filmOn(); }
}
await filmOff(); await hand.stop();
for (const q of new Set(log.filter((l) => l.status === 404).map((l) => l.ask.replace(/^\S* /, '')))) say(`not in the answers: ${q}`);
say(`${who}: ${done} of ${plan.screens.length} screens filmed, ${crashes.length} problem(s)`);
process.exit(0);
