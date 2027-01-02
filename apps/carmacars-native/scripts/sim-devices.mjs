#!/usr/bin/env node
// REQ-1323 (the owner, Dec 24: "actually emulate and simulate all the app builds ... in iPhone Duo, iPad, regular iPhone, all of the
// modes, so that they're all thoroughly tested"): the real app on a Simulator with real touches, for each portal. Per screen: a picture in every
// way the device is held; reading further down and back up never refreshes; a pull from the very top does; a conversation stays
// open; folding and opening the iPhone Duo keeps the screen. Then every tab is tapped. A second, short round has larger text, a
// third the dark appearance. The site's answers are kept ones (record-answers.mjs), so the Mac runs only the Simulator.
//   node scripts/sim-devices.mjs --kind duo|phone|pad --udid <simulator> --answers build/answers --out build/tour --minutes 34
//   node scripts/sim-devices.mjs --kind web --web build/web --port 4610 ...     the same check on the web export, no Mac
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { replay } from './answers.mjs';
import { finger } from './fingers.mjs';
import { crashSince, reports, sim, sleep } from './sim-app.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const kind = arg('kind', 'duo'); const udid = arg('udid'); const out = arg('out', 'build/tour'); const dir = arg('answers', 'build/answers'); const PORT = 4604;
const MINUTES = Number(arg('minutes', '34')); const MAX = Number(arg('max', '99')); const only = arg('who')?.replace(/[[\]"\s]/g, '').split(',');
mkdirSync(out, { recursive: true });
const people = JSON.parse(readFileSync(`${dir}/screens.json`, 'utf8')).filter((p) => !only || only.includes(p.who));
const say = (t) => { console.log(t); appendFileSync(`${out}/log.txt`, `${t}\n`); };
const bad = []; const crashes = []; const missed = []; let checks = 0;
const check = (ok, what) => { checks++; if (!ok) { bad.push(what); say(`  FAIL ${what}`); } return ok; };
const { log, server: site } = await replay({ dir, port: Number(arg('port', '3000')), web: arg('web') });
const hand = await finger(kind, kind === 'web' ? `http://localhost:${arg('port', '3000')}` : udid);
if (kind !== 'web') sim('privacy', udid, 'grant', 'location', 'ca.carmacars.app');

// the app asks what to do next (src/ui/tour.ts); it is told to ask again every 20 s while the finger works, as a phone gives up
// on an answer that takes a minute
let waiting = null; let told = null; let holding; const wrong = []; const heard = [];
const tour = createServer((req, res) => {
  let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => {
    res.setHeader('content-type', 'application/json'); waiting = res; clearTimeout(holding);
    holding = setTimeout(() => { if (waiting === res) { waiting = null; res.end('{"hold":true}'); } }, 20000);
    const say1 = JSON.parse(b || '{}'); wrong.push(...(say1.wrong ?? [])); heard.push(...(say1.notes ?? []));
    if (told) { const t = told; told = null; t(say1); }
  });
}).listen(PORT);
let app = null;
/** what the app says next; a closed or stuck app is an error */
async function answer(p) {
  let got; void p.then((v) => { got = v; });
  for (const t = Date.now(); !got;) {
    await sleep(200);
    if (!app.alive()) throw new Error('closed');
    if (Date.now() - t > 90000) { say(`STUCK, its threads:\n${app.stack()}`); throw new Error('stuck for 90 s'); }
  }
  return got;
}
const next = () => new Promise((r) => { told = r; });
async function tell(what) {
  for (let i = 0; !waiting && i < 200; i++) await sleep(100);
  const p = next(); const res = waiting; waiting = null; clearTimeout(holding);
  if (!res) throw new Error(app.alive() ? 'does not ask any more' : 'closed');
  res.end(JSON.stringify(what)); return answer(p);
}
const where = async () => (await tell({ where: true })).note?.replace(/^at /, '');
const gets = (from, to = Infinity) => [...new Set(log.filter((l) => l.t >= from && l.t < to && / GET \/api\/m\/v1\//.test(l.ask) && !/\/(glance|config|badges?)\b/.test(l.ask)).map((l) => l.ask))];
/** was the page (what it read as it opened) read again since? A page of the site is its one "screen" answer. */
const readAgain = (page, since, some) => { const now = gets(since); const n = page.filter((k) => now.includes(k)).length; return some ? n > 0 : n >= Math.max(1, Math.ceil(page.length / 2)); };
// how much longer than a folded iPhone Duo a page must be to scroll here
const LONG = { duo: 500, web: 500, phone: 900, pad: 2600 }[kind];

async function look(who, n, s, gestures) {
  const name = `${who}-${String(n).padStart(2, '0')}`; const t0 = Date.now();
  if ((await tell({ path: `app:${s.path}` })).note !== 'shown') throw new Error('not shown');
  let page = gets(t0); const own = page.filter((k) => /\/screen\?/.test(k)); if (own.length) page = own;
  const { w, h } = await hand.size(); const x = Math.round((w - (hand.rail && w < 500 ? 84 : 0)) * 0.45); const at = await where();
  const drag = async (a, b) => { const t = Date.now(); await hand.swipe(x, Math.round(h * a), x, Math.round(h * b)); await sleep(1300); return t; };
  // far enough to refresh, not so far that a work list opens its row of actions (web/src/features/pull-refresh/model.ts)
  // and each try from a little lower: a finger that lands on a text field moves nothing
  const pull = (i = 0) => drag(0.3 + (i % 4) * 0.07, 0.3 + (i % 4) * 0.07 + 230 / h);
  await hand.shot(`${out}/${name}-${hand.first}.jpg`);
  check(await hand.seen('page-problem') !== true, `${who} ${s.path}: the page opens, not "This page did not open"`);
  if (gestures && /chat$/.test(s.path)) {
    for (let i = 0; i < 3; i++) await drag(0.3, 0.7);
    check(await where() === at, `${who} ${s.path}: a conversation stays open when it is read back up`);
    await hand.shot(`${out}/${name}-read-up.jpg`);
  } else if (gestures && s.row) {
    const t = Date.now();
    if (!await hand.press({ id: 'msg-row' })) await hand.tap(s.row.x, s.row.y);
    await sleep(2500); await hand.shot(`${out}/${name}-conversation.jpg`);
    for (let i = 0; i < 3; i++) await drag(0.35, 0.7);
    check(!readAgain(page, t), `${who} ${s.path}: the page behind a conversation is not read again`);
    const seen = await hand.seen('msg-log'); if (seen !== null) check(seen, `${who} ${s.path}: the conversation stays open when it is read back up`);
    await hand.shot(`${out}/${name}-read-up.jpg`);
  } else if (gestures && s.more > LONG && page.length) {
    await drag(0.8, 0.3); await drag(0.8, 0.3); await hand.shot(`${out}/${name}-down.jpg`);
    const t = await drag(0.4, 0.55);
    check(!readAgain(page, t), `${who} ${s.path}: a drag down in the middle of the page only scrolls (read again: ${gets(t).filter((k) => page.includes(k)).join(', ')})`);
    check(await where() === at, `${who} ${s.path}: the screen stays after a scroll`);
    if (s.pull) { let again = false; for (let i = 0; i < 8 && !again; i++) again = readAgain(page, await pull(i), true); check(again, `${who} ${s.path}: a pull at the top refreshes`); }
  } else if (gestures && s.pull && page.length) { let again = false; for (let i = 0; i < 3 && !again; i++) again = readAgain(page, await pull(i), true); check(again, `${who} ${s.path}: a pull at the top refreshes`); }
  // the bar over a page that is not at its top
  if (!gestures && s.more > LONG) { await drag(0.8, 0.3); await hand.shot(`${out}/${name}-down.jpg`); }
  // scrolled part of the way, then turned, opened and folded: the same screen, no new start, no new sign-in
  if (gestures && s.more > LONG) await drag(0.7, 0.4);
  const t1 = Date.now();
  for (const [pose, take] of Object.entries(hand.poses)) if (pose !== hand.first) { await take(); await sleep(1500); await hand.shot(`${out}/${name}-${pose}.jpg`); check(await where() === at, `${who} ${s.path}: the same screen when the device is held "${pose}"`); }
  await hand.poses[hand.first](); await sleep(800);
  // opened a second time with the page on screen: another Almash app closed there, every time (Jan 1)
  if (gestures && kind === 'duo') { await hand.poses.open(); await sleep(1500); check(await where() === at, `${who} ${s.path}: the same screen when it is opened a second time`); await hand.poses[hand.first](); await sleep(800); }
  if (gestures && s.row && kind !== 'duo') check(await hand.seen('msg-log'), `${who} ${s.path}: the open conversation is still open after the device was turned or opened`);
  check(await where() === at && !log.some((l) => l.t > t1 && /^sign-in/.test(l.ask)), `${who} ${s.path}: the same screen when it is back as before`);
  if (gestures) await hand.shot(`${out}/${name}-back.jpg`);
  await where(); const was = [...new Set(wrong.splice(0))]; check(!was.length, `${who} ${s.path}: nothing went wrong in the app (${was.join(' | ')})`);
}
async function tapTabs(p) {
  for (const t of p.tabs) {
    if (!(hand.rail ? (await hand.tap(t.x, t.y), true) : await hand.press({ label: t.label }))) { check(false, `${p.who}: no tab "${t.label}"`); continue; }
    await sleep(1500); const at = await where();
    check(at === t.path, `${p.who}: the tab "${t.label}" opens ${t.path} (${at})`); await hand.shot(`${out}/${p.who}-tab-${t.id.replace('rail-', '')}.jpg`);
  }
}
async function begin(p) {
  const first = next(); app = await hand.start({ url: `http://localhost:${PORT}`, email: p.email, password: 'local' });
  const { note } = await answer(first); await hand.allow?.(); say(`${p.who}: ${note}`);
  if (p.email && note !== 'signed in') throw new Error(note);
}
// Apple's own Settings on the same device, to hold our bars against
if (kind !== 'web') { sim('launch', udid, 'com.apple.Preferences'); await sleep(8000); await hand.shot(`${out}/apple-settings.jpg`); sim('terminate', udid, 'com.apple.Preferences'); }
// a finger in the box of a chat: the keyboard comes and the box stands on it (its code stopped on every phone, unseen, Dec 25;
// then the keyboard lay over the box). Before the person's pages, as a lost Mac took it with the end of the walk
const BOXES = { renter: [['/chat', 'Write a message', 'chat-input'], ['/trip/S-00001/chat', 'Your message', 'message'], ['/account/profile', 'Country']], admin: [['/s?path=%2Fadmin%2Fmessages', 'Message', 'msg-input']] };
async function type(p) {
  const boxes = BOXES[p.who]; if (!boxes || kind === 'web') return;
  try {
    await begin(p); await hand.poses[hand.first]();
    for (const [n, [at, label, id]] of boxes.entries()) for (const pose of [hand.first, ...(kind === 'duo' ? ['open'] : [])]) {
      await hand.poses[pose](); if ((await tell({ path: `app:${at}` })).note !== 'shown') throw new Error('not shown');
      const { w, h } = await hand.size(); const name = `typing-${p.who}-${n + 1}-${pose}`;
      const row = p.screens.find((x) => x.path === at)?.row;
      if (row) { if (!await hand.press({ id: 'msg-row' })) await hand.tap(row.x, row.y); await sleep(2500); }
      let box = await hand.place?.(label, id);
      // a field of a form: brought to the lower part of the screen, where the keyboard will come
      if (n === 2) { if (!box) continue; for (let i = 0; i < 5 && box.ok && box.y > h - 120; i++) { await hand.swipe(w * 0.45, h * 0.7, w * 0.45, h * 0.5); await sleep(1200); box = await hand.place(label); } }
      await hand.tap(box?.ok ? box.x : Math.round((w - (hand.rail && w < 500 ? 84 : 0)) * 0.4), box?.ok ? box.y : h - (hand.rail ? 48 : 62));
      await sleep(2500); await hand.shot(`${out}/${name}.jpg`); await sleep(5000); await hand.shot(`${out}/${name}-later.jpg`);
      const up = await hand.place?.(label, id); say(`${name}: the box was at ${JSON.stringify(box)}, is at ${JSON.stringify(up)} of ${h}`);
      if (up && kind === 'phone') check(up.ok && up.y < h * 0.66, `${name}: the box stands above the keyboard`);
      // the first message of the live chat: the app asks before our assistant reads it (REQ-1184), and Allow closes the question
      if (id === 'chat-input' && hand.type && up?.ok) {
        await hand.type('Do you deliver to the airport?'); await hand.press({ id: 'chat-send' }); await sleep(2000); await hand.shot(`${out}/ai-question-${p.who}.jpg`);
        check(await hand.press({ label: 'Allow' }), `${name}: the app asks before AI reads the chat`); await sleep(4000); await hand.shot(`${out}/ai-question-${p.who}-allowed.jpg`);
        check(await hand.press({ label: 'Allow' }) === false, `${name}: Allow closes the question`);
      }
      await tell({ where: true }); say(`  the app heard: ${heard.splice(0).join('; ')}`);
      const was = [...new Set(wrong.splice(0))]; check(!was.length, `${name}: nothing went wrong in the app (${was.join(' | ')})`);
    }
  } catch (e) { crashes.push({ who: p.who, path: 'typing', kind: String(e.message) }); say(`CRASH typing ${e.message}`); }
}
const until = Date.now() + MINUTES * 60000;
/** one person's screens; when the app closes it is recorded and started again at the next screen */
async function tour1(p, tag, screens, end, pictures) {
  let i = 0; let tabs = pictures; let starts = 0; let going = false;
  while (i < screens.length && Date.now() < end && starts < 6) {
    const before = new Set(reports());
    try {
      if (!going) { starts++; await begin(p); going = true; await hand.poses[hand.first](); }
      const s = screens[i]; say(`${new Date().toISOString().slice(11, 19)} ${p.who}${tag} ${i + 1}/${screens.length} ${s.path}`);
      // real gestures on the first six after More; pictures of all
      if (pictures) { if ((await tell({ path: `app:${s.path}` })).note !== 'shown') throw new Error('not shown'); await hand.shot(`${out}/${p.who}${tag}-${String(i + 1).padStart(2, '0')}.jpg`); }
      else await look(p.who, i + 1, s, i > 0 && i < 7);
      if (!tabs) { tabs = true; await tapTabs(p); }
      if (!app.alive()) throw new Error('closed');
      i++;
    } catch (e) {
      await sleep(4000); const c = { who: p.who, path: screens[i]?.path ?? 'at start', kind: String(e.message), ...(kind === 'web' ? {} : crashSince(before)) };
      crashes.push(c); say(`CRASH ${JSON.stringify(c)}`); going = false; i++;
      await hand.shot(`${out}/${p.who}${tag}-problem-${crashes.length}.jpg`).catch(() => {});
      // the app cannot open at all: no use holding the Mac for an hour
      if (crashes.length === 2 && i === 2 && p === people[0] && await hand.seen('page-problem').catch(() => false)) { say('STOPPED: the app opens to "This page did not open"; the picture says why'); process.exit(1); }
    }
  }
  for (const s of screens.slice(i)) missed.push(`${p.who}${tag} ${s.path}`);
}
for (const [n, p] of people.entries()) { await type(p); await tour1(p, '', p.screens.slice(0, MAX), Date.now() + (until - Date.now()) / (people.length - n), false); }
const some = people.filter((p) => ['renter', 'admin'].includes(p.who));
if (kind !== 'web') for (const [tag, ...set] of [['-text', 'content_size', 'accessibility-medium'], ['-dark', 'appearance', 'dark']]) {
  sim('ui', udid, ...set);
  for (const p of some) await tour1(p, tag, p.screens.slice(1, 6), Date.now() + 120000, true);
  sim('ui', udid, set[0], tag === '-dark' ? 'light' : 'large');
}
await hand.stop(); tour.close(); tour.closeAllConnections(); site.close(); site.closeAllConnections();
// a question the kept answers do not hold: the picture may then show an empty part
const unknown = [...new Set(log.filter((l) => l.status === 404).map((l) => l.ask.replace(/^\S* /, '')))];
writeFileSync(`${out}/result.json`, JSON.stringify({ kind, checks, failed: bad, crashes, not_reached: missed, not_in_the_answers: unknown }, null, 1));
for (const m of missed) say(`NOT REACHED ${m}`);
say(`${kind}: ${checks} checks, ${bad.length} failed, ${crashes.length} close(s), ${missed.length} screen(s) not reached`);
process.exit(bad.length || crashes.length || missed.length ? 1 : 0);
