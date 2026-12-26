#!/usr/bin/env node
// REQ-1428 (the owner, Dec 26: "the signing isn't working"): signs on the real app with a real finger. On an iPhone a page can move
// away under a finger that draws, which no browser shows. The page is a document sent for signature, with made-up answers: the
// name is typed, the page scrolled with the keyboard open, four strokes drawn (three up and down, as in a real name), the tick
// set and the document sent. The last stroke goes sideways: iOS 26 took that as "go back" and closed the page. What arrives is the proof: signature.png must hold every stroke.
//   node scripts/sim-sign.mjs --udid <simulator> --answers build/answers --out build/sign
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { replay } from './answers.mjs';
import { finger } from './fingers.mjs';
import { sleep } from './sim-app.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const out = arg('out', 'build/sign'); mkdirSync(out, { recursive: true });
const say = (t) => { console.log(t); appendFileSync(`${out}/log.txt`, `${t}\n`); };
const bad = []; const check = (ok, what) => { say(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) bad.push(what); };
let sent = null;
await replay({ dir: arg('answers', 'build/answers'), port: 3000, mine: (req, body) => {
  if (!req.url.startsWith('/api/m/v1/links/sign/document/')) return null;
  if (req.method === 'POST') { sent = JSON.parse(body.toString('utf8')); return { ok: true, data: { complete: true } }; }
  return { ok: true, data: { found: true, title: 'Sample agreement', sender: 'the office', name: 'Sam Sample', expires_at: '2027-02-01T15:00:00Z', consent: 'I agree to sign this document electronically.',
    texts: ['Street address', 'City', 'Postal code', 'Emergency contact'].map((label, i) => ({ key: `t${i}`, label })) } };
} });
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
const { w, h } = await hand.size(); const res = waiting; waiting = null; clearTimeout(holding); const open = next(); res.end(JSON.stringify({ path: 'app:/link/sign/document/sample' })); await open; await sleep(1500);
await hand.shot(`${out}/1-open.jpg`);
const PAD = 'Draw your signature. Draw your signature with a finger.';
// a page glides on about as far again as the finger moved it, so the finger goes half way (it passed the field by, each time)
// the page is moved at its right edge: a finger at the left edge is the iPhone's own way back
const reach = async (label, id) => { for (let i = 0; i < 12; i++) { const f = await hand.place(label, id); say(`     ${label}: ${f.ok ? Math.round(f.y) : 'not there'} of ${Math.round(h)}`); if (!f.ok) return f; if (f.y > 150 && f.y < h * 0.55) return f; const by = Math.max(-h * 0.35, Math.min(h * 0.35, f.y - h * 0.42)) * 0.45; await hand.swipe(w - 24, h * 0.42 + by / 2, w - 24, h * 0.42 - by / 2); await sleep(900); } return hand.place(label, id); };
for (const [label, text] of [['Street address', '1 Sample Street'], ['City', 'Toronto'], ['Postal code', 'M5V 1A1'], ['Emergency contact', 'Alex Sample'], ['Your full legal name', 'Sam Sample']]) {
  const f = await reach(label); const seen = f.ok && f.y > 130 && f.y < h * 0.6; check(seen, `the field "${label}" is there, clear of the title and the keyboard`); if (!seen) continue;
  await hand.tap(f.x, f.y); await sleep(900); await hand.type(text); await sleep(500);
}
await hand.shot(`${out}/2-typed.jpg`); await hand.type('\n'); await sleep(900);
const pad = await reach(PAD); check(pad.ok, 'the signature box is there'); await sleep(800);
await hand.shot(`${out}/3-box.jpg`);
for (const [n, [dx, y1, y2]] of [[-0.3, 55, -55], [-0.12, -55, 55], [0.06, 55, -55], [0.12, 10, -10]].entries()) {
  const at = await hand.place(PAD); const x = w * (0.5 + dx);
  await hand.swipe(x, pad.y + y1, x + (n === 3 ? w * 0.22 : 18), pad.y + y2); await sleep(700);
  const now = await hand.place(PAD); check(Math.abs(now.y - at.y) < 2, `stroke ${n + 1}: the page stands still (the box was at ${Math.round(at.y)}, is at ${Math.round(now.y)})`);
  await hand.shot(`${out}/4-stroke-${n + 1}.jpg`);
  if (Math.abs(now.y - pad.y) > 2) pad.y = now.y;
}
const tick = await reach('I agree to sign this document electronically.', 'sign-doc-agree'); if (tick.ok) await hand.tap(tick.x, tick.y); await sleep(600);
const go = await reach('Sign the document', 'sign-doc-submit'); await hand.shot(`${out}/5-ready.jpg`); if (go.ok) await hand.tap(go.x, go.y); await sleep(4000); await hand.shot(`${out}/6-sent.jpg`);
check(!!sent, 'the signed document is sent'); if (sent) { writeFileSync(`${out}/signature.png`, Buffer.from(String(sent.drawn).split(',').pop(), 'base64')); check(sent.typedName === 'Sam Sample', `the name arrives as typed (${sent.typedName})`); }
await hand.stop(); say(`${bad.length} fault(s)`); process.exit(0);
