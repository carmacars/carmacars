#!/usr/bin/env node
// REQ-1123: the widget seen with data on the Android emulator, as sim-widgets.mjs does on the iPhone Simulator. The real app
// signs in as a test Admin against saved answers, the widget is dragged from the launcher's widget list to the Home Screen,
// and each kind of person gets a picture. It fails when the widget says "Sign in" or has no figure.
//   node --experimental-strip-types scripts/android-widgets.mjs <apk> [out dir]     (platform android-widgets, apps-native.yml)
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import { show, site, upload } from './widget-site.mjs';

const [apk, out = 'build/android-widgets'] = process.argv.slice(2);
const APP = 'ca.carmacars.app';
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 1 << 27 });
const sh = (c) => adb('shell', c).toString();
const shot = (name) => writeFileSync(`${out}/${name}.png`, adb('exec-out', 'screencap', '-p'));
/** every node on the screen: its words and its middle */
function nodes(name) {
  let xml = '';
  for (let i = 0; i < 4 && !xml.includes('<node'); i++) { try { sh('uiautomator dump /sdcard/ui.xml'); xml = sh('cat /sdcard/ui.xml'); } catch { /* the screen was moving */ } }
  if (name) writeFileSync(`${out}/${name}.xml`, xml);
  return [...xml.matchAll(/<node [^>]*>/g)].map(([n]) => {
    const at = (k) => (n.match(new RegExp(` ${k}="([^"]*)"`)) ?? [])[1] ?? '';
    const [x1, y1, x2, y2] = (at('bounds').match(/\d+/g) ?? [0, 0, 0, 0]).map(Number);
    return { words: at('text') || at('content-desc'), kind: at('class'), id: at('resource-id'), pkg: at('package'), x: (x1 + x2) >> 1, y: (y1 + y2) >> 1, w: x2 - x1, h: y2 - y1 };
  });
}
const tap = async (re, name) => { const n = nodes(name).find((x) => re.test(x.words) && x.w); if (n) { sh(`input tap ${n.x} ${n.y}`); await sleep(2500); } return !!n; };

show('admin');
let note = null;
const ask = createServer((req, res) => { let t = ''; req.on('data', (d) => { t += d; }); req.on('end', () => { note = JSON.parse(t || '{}').note ?? ''; res.setHeader('content-type', 'application/json'); res.end('{"done":true}'); }); }).listen(4602);
adb('wait-for-device'); adb('install', '-r', '-g', apk); adb('reverse', 'tcp:3000', 'tcp:3000'); adb('reverse', 'tcp:4602', 'tcp:4602');
const start = () => sh(`monkey -p ${APP} -c android.intent.category.LAUNCHER 1`);
start();
for (let i = 0; i < 120 && note === null; i++) await sleep(1000);
console.log(`the app: ${note ?? 'no answer in 2 minutes'}`);
console.log(`UPLOAD ${upload.text}\nUPLOAD licence picture ${upload.put}`);
if (upload.bytes) writeFileSync(`${out}/0-upload.jpg`, upload.bytes);
await sleep(15000); shot('0-app');
writeFileSync(`${out}/app.log`, adb('logcat', '-d', '-t', '4000', '*:W').toString().split('\n').filter((l) => /ReactNative|carmacars|AndroidRuntime|linker|dlopen|Skia/i.test(l)).join('\n'));

// the launcher's widget list, then the widget dragged to the Home Screen
const [W, H] = sh('wm size').match(/\d+/g).map(Number);
sh('input keyevent KEYCODE_HOME'); await sleep(2500);
sh(`input swipe ${W >> 1} ${Math.round(H * 0.45)} ${W >> 1} ${Math.round(H * 0.45)} 1500`); await sleep(2000);
if (!await tap(/^Widgets$/i, '1-menu')) shot('1-menu');
// a tap while the list still glides lands on another app's row (Calendar, Dec 25): the row must stand still, and only our own
// open row counts
let open = false; let was = -1; let tapped = false;
for (let i = 0; i < 24 && !open; i++) {
  const n = nodes('2-list'); open = n.some((x) => /^Your day/.test(x.words) && x.h > 20);
  const row = n.find((x) => /^CarmaCars/.test(x.words) && x.w);
  if (open) break;
  if (row && row.y === was && !tapped) { sh(`input tap ${row.x} ${row.y}`); tapped = true; await sleep(2500); continue; }
  if (!row || tapped) { sh(`input swipe ${W >> 1} ${Math.round(H * 0.75)} ${W >> 1} ${Math.round(H * 0.5)} 600`); await sleep(2000); }
  was = row?.y ?? -1; await sleep(1000);
}
await sleep(1500); shot('2-list');
const list = nodes('3-list');
// the preview is the big part under the CarmaCars row
const cell = list.filter((n) => /widget_preview|widget_cell|widgets_cell/i.test(n.id) && n.w > W * 0.3).sort((a, b) => b.w * b.h - a.w * a.h)[0] ?? list.filter((n) => /Your day/.test(n.words)).map((n) => ({ ...n, y: n.y - 200 }))[0];
if (cell) { sh(`input draganddrop ${cell.x} ${cell.y} ${W >> 1} ${Math.round(H * 0.4)} 3000`); await sleep(5000); }
shot('4-dropped'); sh('input keyevent KEYCODE_HOME'); await sleep(3000);

let bad = upload.ok() ? 0 : 1;
if (bad) console.log('::error::no photo arrived from the app (UPLOAD line above)');
for (const who of ['admin', 'staff', 'sales', 'owner', 'renter']) {
  show(who); sh(`am force-stop ${APP}`); note = null; start();
  for (let i = 0; i < 60 && note === null; i++) await sleep(1000);
  await sleep(15000); sh('input keyevent KEYCODE_HOME'); await sleep(4000);
  shot(`7-${who}`);
  const words = nodes(`7-${who}`).filter((n) => n.words).map((n) => n.words).join(' | ');
  console.log(`SEEN ${who}: ${words}`);
  if (/Sign in|Open CarmaCars/.test(words) || !/Cars out|Next job|Open leads|Return/i.test(words)) { console.log(`::error::the Android widget shows nothing useful for ${who}`); bad++; }
}
ask.close(); site.close();
process.exit(bad || !note?.startsWith('signed in') ? 1 : 0);
