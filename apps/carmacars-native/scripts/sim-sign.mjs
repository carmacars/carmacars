#!/usr/bin/env node
// REQ-1428 (the owner, Dec 26: "the signing isn't working"): signs on the real app with a real finger. On an iPhone a page can move
// away under a finger that draws, which no browser shows. The page is a document sent for signature, with made-up answers: the
// name is typed, the page scrolled with the keyboard open, four strokes drawn (three up and down, as in a real name), the tick
// set and the document sent. The last stroke goes sideways: iOS 26 took that as "go back" and closed the page. What arrives is the proof: signature.png must hold every stroke.
//   node scripts/sim-sign.mjs --udid <simulator> --answers build/answers --out build/sign
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { replay } from './answers.mjs';
import { AGREE, FIELDS, PAD, PATH, PHOTOS, STROKES, answer, photos, picture, signed, verdicts } from './sign-sample.mjs';
import { finger } from './fingers.mjs';
import { sleep } from './sim-app.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const out = arg('out', 'build/sign'); mkdirSync(out, { recursive: true });
const say = (t) => { console.log(t); appendFileSync(`${out}/log.txt`, `${t}\n`); };
const bad = []; const check = (ok, what) => { say(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) bad.push(what); };
await replay({ dir: arg('answers', 'build/answers'), port: 3000, mine: answer });
const hand = await finger('phone', arg('udid'));
// the app asks what to do next (src/ui/tour.ts); it is told to ask again while the finger works
let waiting = null; let told = null; let holding;
createServer((req, res) => {
  let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => {
    waiting = res; clearTimeout(holding); holding = setTimeout(() => { if (waiting === res) { waiting = null; res.end('{"hold":true}'); } }, 20000);
    if (told) { const t = told; told = null; t(JSON.parse(b || '{}')); }
  });
}).listen(4604);
const next = () => new Promise((r) => { told = r; });
const first = next(); await hand.start({ url: 'http://localhost:4604' }); await first; await hand.allow();
const { w, h } = await hand.size(); const res = waiting; waiting = null; clearTimeout(holding); const open = next(); res.end(JSON.stringify({ path: PATH })); await open; await sleep(1500);
await hand.shot(`${out}/1-open.jpg`);
// a page glides on about as far again as the finger moved it, so the finger goes half way (it passed the field by, each time)
// the page is moved at its right edge: a finger at the left edge is the iPhone's own way back
const reach = async (label, id) => { for (let i = 0; i < 12; i++) { const f = await hand.place(label, id); say(`     ${label}: ${f.ok ? Math.round(f.y) : 'not there'} of ${Math.round(h)}`); if (!f.ok) return f; if (f.y > 150 && f.y < h * 0.55) return f; const by = Math.max(-h * 0.35, Math.min(h * 0.35, f.y - h * 0.42)) * (i < 3 ? 0.45 : 0.25); await hand.swipe(w - 24, h * 0.42 + by / 2, w - 24, h * 0.42 - by / 2); await sleep(900); } return hand.place(label, id); };
for (const [label, text] of FIELDS) {
  const f = await reach(label); const seen = f.ok && f.y > 130 && f.y < h * 0.6; check(seen, `the field "${label}" is there, clear of the title and the keyboard`); if (!seen) continue;
  await hand.tap(f.x, f.y); await sleep(900); await hand.type(text); await sleep(500); // all at once: slow letters hid that fast ones are lost or land in the wrong place (Jan 1)
  await hand.shot(`${out}/2-typed-${label.split(' ')[0]}.jpg`); await hand.type('\n'); await sleep(900); // the keyboard goes: with it up the page sprang past the next field
}
await hand.shot(`${out}/2-typed.jpg`);
const pad = await reach(PAD); check(pad.ok, 'the signature box is there'); await sleep(800);
await hand.shot(`${out}/3-box.jpg`);
// the box is 170 high and 32 from each side of the page
const px = (p) => 32 + p * (w - 64); const py = (p) => (p - 0.5) * 170;
for (const [n, [x1, y1, x2, y2]] of STROKES.entries()) {
  const at = await hand.place(PAD);
  await hand.swipe(px(x1), at.y + py(y1), px(x2), at.y + py(y2)); await sleep(700);
  const now = await hand.place(PAD); check(Math.abs(now.y - at.y) < 2, `stroke ${n + 1}: the page stands still (the box was at ${Math.round(at.y)}, is at ${Math.round(now.y)})`);
  await hand.shot(`${out}/4-stroke-${n + 1}.jpg`);
}
const tick = await reach(AGREE, 'sign-doc-agree'); if (tick.ok) await hand.tap(tick.x, tick.y); await sleep(600);
const go = await reach('Sign the document', 'sign-doc-submit'); await hand.shot(`${out}/5-ready.jpg`); if (go.ok) await hand.tap(go.x, go.y); await sleep(4000); await hand.shot(`${out}/6-sent.jpg`);
for (const [ok, what] of verdicts()) check(ok, what);
if (signed.sent) writeFileSync(`${out}/signature.png`, picture());
// REQ-1370: many photos at once, in the iPhone's own picker, with no question about the photos first
for (let i = 0; i < 25 && !waiting; i++) await sleep(1000); // the app asks again every 20 s
if (waiting) { const r = waiting; waiting = null; clearTimeout(holding); const there = next(); r.end(JSON.stringify({ path: PHOTOS })); await there; await sleep(2500); }
await hand.shot(`${out}/7-returned.jpg`); const roll = await reach('returned-photos-input', 'returned-photos-input'); // the dashboard's button takes one photo only
check(roll.ok, 'the camera roll button is there');
if (roll.ok) {
  await hand.tap(roll.x, roll.y); await sleep(3000); await hand.shot(`${out}/8-picker.jpg`);
  const p = await hand.photos(3, `${out}/9-picked.jpg`); check(p.ok, `three of ${p.there} photos are picked at once`); if (p.tree) writeFileSync(`${out}/picker.txt`, p.tree);
  for (let i = 0; i < 20 && photos.length < 2; i++) await sleep(1000);
  await sleep(2500); await hand.shot(`${out}/10-one-failed.jpg`); check(photos.length === 2, 'the second photo is refused once, the others arrive');
  const again = await reach('Send again'); check(again.ok, 'the one that failed is still there to send again'); if (again.ok) await hand.tap(again.x, again.y);
  for (let i = 0; i < 20 && photos.length < 3; i++) await sleep(1000);
  check(photos.length === 3 && photos.every((n) => n > 5000), `three photos arrive (${photos.join(', ')} bytes)`); await sleep(1500); await hand.shot(`${out}/11-added.jpg`);
}
await hand.stop(); say(`${bad.length} fault(s)`); process.exit(0);
