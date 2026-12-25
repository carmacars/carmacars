#!/usr/bin/env node
// REQ-1252 (owner, Dec 16: "the car drive off from the cutout sometimes has the entire image move and then if u go back and
// then click it again, the cutoff moves"): taps a car card, goes back, taps it again, three times, and looks at the picture
// itself: only the car may leave; the room behind it stays still; back on the list the car stands where it stood.
// Runs on the app's web export beside a local site, as crash-test.mjs, with the phone's own drawing library (Skia) loaded:
// Run it after any change to CarCard.tsx, the cutouts or the drive-off; no unit test can see the picture:
//   node scripts/drive-test.mjs --app http://localhost:4600 --out /tmp/drive
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const APP = arg('app', 'http://localhost:4600'); const out = arg('out', '/tmp/drive'); mkdirSync(out, { recursive: true });
const { chromium } = createRequire(import.meta.url)('playwright');
// a test car: a red block in a room of grey bands, its cutout, and the empty room
const png = (px) => {
  const W = 600, H = 400; const raw = Buffer.alloc((W * 4 + 1) * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) raw.set(px(x, y), y * (W * 4 + 1) + 1 + x * 4);
  const part = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]); const n = Buffer.alloc(4); n.writeUInt32BE(d.length); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(b)); return Buffer.concat([n, b, c]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(W, 0); head.writeUInt32BE(H, 4); head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(raw)), part('IEND', Buffer.alloc(0))]);
};
const car = (x, y) => x >= 180 && x < 420 && y >= 180 && y < 300;
const room = (x) => (Math.floor(x / 60) % 2 ? [70, 70, 80, 255] : [130, 130, 140, 255]);
const PICS = { render: png((x, y) => (car(x, y) ? [225, 10, 20, 255] : room(x))), matte: png((x, y) => (car(x, y) ? [255, 255, 255, 255] : [0, 0, 0, 0])), plate: png((x) => room(x)) };

const kit = new URL('../node_modules/canvaskit-wasm/bin/', import.meta.url);
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true })).newPage();
await page.route('**/ck/*', (r) => r.fulfill({ body: readFileSync(new URL(r.request().url().split('/').pop(), kit)), contentType: r.request().url().endsWith('.wasm') ? 'application/wasm' : 'text/javascript' }));
await page.route('**/drive-pic/*', (r) => r.fulfill({ body: PICS[r.request().url().split('/').pop().replace('.png', '')], contentType: 'image/png', headers: { 'access-control-allow-origin': '*' } }));
// the page's own script starts once Skia is there, as on a phone
await page.route((u) => u.origin === new URL(APP).origin && !/\/(api|_expo|assets|ck|drive-pic|_next)\/|\.\w+$/.test(u.pathname), async (r) => {
  const res = await r.fetch(); const html = await res.text(); const srcs = [...html.matchAll(/<script src="([^"]+)"[^>]*><\/script>/g)];
  await r.fulfill({ response: res, body: srcs.reduce((h, m) => h.replace(m[0], ''), html).replace('</body>', `<script src="/ck/canvaskit.js"></script><script>CanvasKitInit({locateFile:(f)=>'/ck/'+f}).then((k)=>{window.CanvasKit=k;for(const u of ${JSON.stringify(srcs.map((m) => m[1]))}){const s=document.createElement('script');s.async=false;s.src=u;document.body.appendChild(s);}});</script></body>`) });
});
let slug = '';
await page.route(/\/api\/m\/v1\/.*(fleet|cars)/, async (r) => {
  const res = await r.fetch(); const j = await res.json().catch(() => null); const d = j?.data ?? j;
  const c = d?.cars?.find((x) => !x.is_sample) ?? d?.cars?.[0];
  if (c) {
    slug ||= c.slug; const u = (n) => `${APP}/drive-pic/${n}.png`;
    const t = d.cars.find((x) => x.slug === slug);
    if (t) { t.cover = { url: u('render'), alt: 'test', sample: false, placeholder: false, facing: 'right', matte: { url: u('matte'), plate: u('plate') } }; t.photos = 1; t.studio = []; }
  }
  await r.fulfill({ response: res, json: j });
});
await page.goto(`${APP}/cars`);
const find = async () => { for (let i = 0; i < 60 && !slug; i++) await page.waitForTimeout(250); const l = page.getByTestId(`car-${slug}`).first(); await l.waitFor({ timeout: 20000 }); await l.scrollIntoViewIfNeeded(); await page.waitForTimeout(800); return l; };
const bad = [];
// where the car is (the red block's left edge and width) and whether the room's bands stand where they stood
const look = async (box) => {
  const shot = await page.screenshot({ clip: box });
  return page.evaluate(async (b64) => {
    const i = new Image(); i.src = `data:image/png;base64,${b64}`; await i.decode();
    const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0);
    const row = (y) => g.getImageData(0, Math.round(y * i.height), i.width, 1).data;
    const reds = []; const d = row(0.6); for (let x = 0; x < i.width; x++) if (d[x * 4] > 170 && d[x * 4 + 1] < 70) reds.push(x);
    const e = row(0.3); let bands = ''; for (let x = 0; x < i.width; x++) bands += e[x * 4] > 100 ? '1' : '0';
    return { left: reds[0] ?? null, wide: reds.length, bands };
  }, shot.toString('base64'));
};
const same = (a, b) => { let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++; return n <= a.length * 0.04; };
let first = null;
for (let round = 1; round <= 3; round++) {
  const l = await find();
  const box = await l.locator('img').first().boundingBox();
  const clip = { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) };
  const still = await look(clip); await page.screenshot({ path: `${out}/${round}-before.png` });
  first ??= still;
  if (still.left === null) bad.push(`round ${round}: the car is not on its card`);
  else if (Math.abs(still.left - first.left) > 2 || !same(still.bands, first.bands)) bad.push(`round ${round}: back on the list the picture is not where it was (${first.left} then ${still.left})`);
  await page.touchscreen.tap(clip.x + clip.width / 2, clip.y + clip.height * 0.6);
  const seen = []; const t0 = Date.now();
  while (Date.now() - t0 < 2500 && new URL(page.url()).pathname === '/cars') { const s = await look(clip); if (new URL(page.url()).pathname !== '/cars') break; seen.push(s); if (seen.length === 4) await page.screenshot({ path: `${out}/${round}-drive.png` }); }
  const moved = seen.filter((s) => s.left === null || Math.abs(s.left - still.left) > 6).length;
  const shaken = seen.filter((s) => !same(s.bands, still.bands)).length;
  console.log(`round ${round}: ${seen.length} pictures, the car moved in ${moved}, the room moved in ${shaken}, opened ${new URL(page.url()).pathname}`);
  if (!moved) bad.push(`round ${round}: the car did not drive`);
  if (shaken) bad.push(`round ${round}: the whole picture moved in ${shaken} of ${seen.length}`);
  if (!new URL(page.url()).pathname.startsWith('/car/')) bad.push(`round ${round}: the car's page did not open`);
  await page.waitForTimeout(600); await page.goBack(); await page.waitForTimeout(900);
}
await browser.close();
writeFileSync(`${out}/result.json`, JSON.stringify(bad));
console.log(bad.length ? `DRIVE TEST FAILED\n${bad.join('\n')}` : 'DRIVE TEST PASSED');
process.exit(bad.length ? 1 : 0);
