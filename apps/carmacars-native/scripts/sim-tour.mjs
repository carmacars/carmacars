#!/usr/bin/env node
// REQ-1281: the crash check on the iPhone Simulator. The real iOS app (a Release build whose site is the local one) signs in
// as each portal and opens its screens one after the other (src/ui/tour.ts); this script hands out the screens, follows their
// links, and when the app closes it records the screen it was on, keeps the crash report, and starts it again from the next.
// --video 1 (platform sim-video) films each portal instead: on every screen a finger (walk-video/Walk.swift, an Xcode UI test)
// presses the buttons and scrolls to the end. <who>-<part>.mov, and events-<who>.jsonl with the time of every screen and press.
// Errors the app caught itself (src/ui/problem.tsx) are read from the local site's error list. Run by apps-native.yml
// (platform sim-tour); by hand on a Mac:
//   DATABASE_URL=postgresql://postgres@127.0.0.1:54322/<db> node scripts/sim-tour.mjs --udid <simulator> --bundle ca.carmacars.app --who admin,renter --max 60
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { account, ownScreens, pattern, PEOPLE, PW, sql } from './local-people.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const udid = arg('udid'); const bundle = arg('bundle', 'ca.carmacars.app'); const out = arg('out', 'build/tour'); const MAX = Number(arg('max', '60')); const PORT = 4601;
// the run always ends with a result: a portal stops at its share of --minutes, or after 5 starts in a row that open no new screen
const MINUTES = Number(arg('minutes', '60'));
mkdirSync(out, { recursive: true });
const sim = (...a) => execFileSync('xcrun', ['simctl', ...a], { encoding: 'utf8' });
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const crashes = [];
// also in a file with the pictures: a job's log cannot be read until the job ends
const say = (t) => { console.log(t); appendFileSync(`${out}/log.txt`, `${t}\n`); };
let st = null;
// the location question would stand over every picture
spawnSync('xcrun', ['simctl', 'privacy', udid, 'grant', 'location', bundle], { stdio: 'ignore' });
const NATIVE = ['app:/more', 'app:/', 'app:/cars', 'app:/saved', 'app:/account/profile', 'app:/account/rewards', 'app:/trackers', 'app:/my-request'];
const VIDEO = arg('video') === '1'; const PRESSES = Number(arg('presses', '5'));
const event = (e) => appendFileSync(`${out}/events-${st.who}.jsonl`, `${JSON.stringify({ at: Date.now(), ...e })}\n`);
// the finger waits here for its next screen; its next question carries what it did on the last one
let finger = null; let answer = null;
const fingerServer = VIDEO ? createServer((req, res) => {
  let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => { const m = JSON.parse(b || '{}'); finger = res; answer?.(m); answer = null; });
}).listen(4603) : null;
// the app waits 60 s for its answer at most, so a screen gets 40
const walk = () => new Promise((resolve) => {
  if (!finger) { resolve(null); return; }
  const late = setTimeout(() => { answer = null; resolve({ closed: false, late: true }); }, 52000);
  answer = (m) => { clearTimeout(late); resolve(m); };
  const to = finger; finger = null; to.end(JSON.stringify({ seconds: 32, presses: PRESSES }));
});
let film = null; let part = 0;
async function filmOn() {
  const file = `${st.who}-${String(++part).padStart(2, '0')}.mov`;
  film = spawn('xcrun', ['simctl', 'io', udid, 'recordVideo', '--codec=h264', '--force', `${out}/${file}`], { stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((r) => { const on = (d) => { if (/Recording started/.test(String(d))) r(); }; film.stdout.on('data', on); film.stderr.on('data', on); setTimeout(r, 15000); });
  event({ film: file });
}
async function filmOff() { if (!film) return; const f = film; film = null; f.kill('SIGINT'); await new Promise((r) => { f.on('exit', r); setTimeout(r, 60000); }); }
const server = createServer((req, res) => {
  let b = ''; req.on('data', (d) => { b += d; }); req.on('end', async () => {
    const m = JSON.parse(b || '{}');
    st.at = Date.now(); if (m.note && m.note !== 'shown') say(`  ${st.who}: ${m.note}`);
    for (const l of m.links ?? []) if (l.startsWith(PEOPLE[st.who].start) && !/logout|sign-out/.test(l)) st.queue.push(l);
    if (VIDEO) {
      if (st.now && m.note === 'shown') {
        event({ shown: st.now });
        const w = await walk(); st.at = Date.now();
        for (const l of w?.log ?? []) { event(l); if (!['press', 'close', 'scroll'].includes(l.kind)) say(`  ${st.who} ${st.now}: "${l.label}" ${l.kind}`); }
        if (w && !w.closed) { say(`  ${st.who} ${st.now}: ${w.late ? 'the finger did not answer' : 'something stayed open'}, starting the app again`); st.again = true; res.destroy(); return; }
        if (st.n % 25 === 0) { await filmOff(); await filmOn(); }
      }
    } else if (st.now) spawnSync('xcrun', ['simctl', 'io', udid, 'screenshot', '--type=jpeg', `${out}/${st.who}-${String(st.n).padStart(3, '0')}.jpg`], { stdio: 'ignore' });
    let next;
    // the same page with other filters stands next to it, so it opens in place
    const base = st.now?.split('?')[0]; const near = st.queue.findIndex((l) => l.split('?')[0] === base && !st.seen.has(pattern(l)));
    if (near > 0) st.queue.unshift(...st.queue.splice(near, 1));
    while (st.queue.length && st.n < MAX) { const p = st.queue.shift(); if (st.seen.has(pattern(p))) continue; st.seen.add(pattern(p)); next = p; break; }
    if (next) { st.n++; st.now = next; say(`${new Date().toISOString().slice(11, 19)} ${st.who} ${st.n} ${next}`); } else st.done = true;
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(next ? { path: next } : { done: true }));
  });
}).listen(PORT);
const REPORTS = path.join(homedir(), 'Library/Logs/DiagnosticReports');
const reports = () => (existsSync(REPORTS) ? readdirSync(REPORTS).filter((f) => /CarmaCars/i.test(f)).map((f) => path.join(REPORTS, f)) : []);
/** the exception and the app's own frames of a crash report */
function reason(file) {
  const [, ...rest] = readFileSync(file, 'utf8').split('\n');
  try {
    const j = JSON.parse(rest.join('\n')); const img = j.usedImages ?? []; const fr = (l) => (l ?? []).slice(0, 14).map((f) => `${img[f.imageIndex]?.name ?? '?'} ${f.symbol ?? ''}`);
    const t = (j.threads ?? []).find((x) => x.triggered);
    return { exception: j.exception, why: j.asi, last: fr(j.lastExceptionBacktrace), thread: fr(t?.frames) };
  } catch { return { raw: rest.join('\n').slice(0, 1500) }; }
}
for (const who of arg('who', 'admin,renter,owner,sales,field').split(',')) {
  st = { who, queue: [PEOPLE[who].start, ...NATIVE, ...await ownScreens(who), 'app:/chat'], seen: new Set(), n: 0, now: null, done: false, at: Date.now() };
  const email = who === 'public' ? '' : await account(who);
  // the UI test takes a minute to start
  for (let i = 0; VIDEO && !finger && i < 300; i++) await sleep(1000);
  if (VIDEO) { if (!finger) say('no finger: the screens are filmed without presses'); part = 0; await filmOn(); }
  const until = Date.now() + (MINUTES * 60000) / arg('who', 'admin,renter,owner,sales,field').split(',').length;
  let idle = 0;
  for (let starts = 0; !st.done && starts < (VIDEO ? 200 : 25) && idle < 5 && Date.now() < until; starts++) {
    const from = st.n;
    const before = new Set(reports());
    const pid = sim('launch', '--terminate-running-process', udid, bundle, '-tourUrl', `http://localhost:${PORT}`, '-tourEmail', email, '-tourPassword', PW).trim().split(' ').pop();
    st.at = Date.now();
    for (;;) {
      await sleep(1000);
      if (st.done || Date.now() > until) break;
      if (st.again) { st.again = false; break; }
      const up = spawnSync('ps', ['-p', pid]).status === 0;
      const stuck = Date.now() - st.at > 90000;
      if (up && !stuck) continue;
      await sleep(4000);
      // still open but not answering: what its threads are doing
      if (up) { const s = spawnSync('sample', [pid, '2', '-mayDie'], { encoding: 'utf8', timeout: 60000 }).stdout ?? ''; const i = s.indexOf('Call graph'); say(`STUCK, its threads:\n${s.slice(i, i + 6000)}`); }
      const file = reports().filter((f) => !before.has(f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
      const c = { who, path: st.now ?? 'at start', kind: up ? 'stuck for 90 s' : 'closed', ...(file ? reason(file) : {}) };
      crashes.push(c); say(`CRASH ${JSON.stringify(c)}`);
      break;
    }
    idle = st.n > from + 1 ? 0 : idle + 1;
  }
  await filmOff();
  say(`${who}: ${st.n} screens opened, ${st.queue.length} links left`);
}
server.close();
if (fingerServer) { finger?.end(JSON.stringify({ done: true })); fingerServer.close(); }
const caught = await sql`select path, message, left(stack, 600) as stack, count(*)::int as n from client_errors where message like 'App %' group by 1, 2, 3 order by n desc limit 80`;
for (const e of caught) console.log(`CAUGHT ${e.n}x ${e.path} ${e.message}\n    ${String(e.stack).split('\n').slice(0, 4).join(' | ')}`);
await sql.end();
writeFileSync(`${out}/result-${arg('who', 'all').replace(/,/g, '-')}.json`, JSON.stringify({ crashes, caught }, null, 1));
console.log(crashes.length || caught.length ? `SIMULATOR TOUR: ${crashes.length} close(s), ${caught.length} caught error(s)` : 'SIMULATOR TOUR PASSED');
process.exit(crashes.length || caught.length ? 1 : 0);
