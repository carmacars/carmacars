#!/usr/bin/env node
// r50 hotfix 2 (5260, REQ-154): the academy lesson videos, rendered on the server (no owner's laptop, no open tab).
//   node scripts/academy-videos.mjs --base https://carmacars.ca [--limit 40] [--max-minutes 100] [--fps 15] [--out dir]
// Asks the site for the lessons with no current video (/api/jobs/academy-video, the jobs' bearer token from
// LINK_SIGNING_KEY), draws every frame with the player's own drawing code (src/features/academy/video.ts drawLesson,
// bundled with esbuild) on a canvas in headless Chromium, encodes an MP4 (H.264, faststart) with ffmpeg and posts it
// back; the site stores it privately and keeps it as the lesson's video for every staff member. The guide screenshots
// are fetched from the site through a local proxy (same origin, so the canvas can be read). With --out the files are
// written there and nothing is posted. The look is the CarmaCars brand (video.ts BRAND, the Inter fonts of web/src/fonts,
// the logo); a video drawn with an older look (LESSON_RENDER_VERSION) is made again. Run by .github/workflows/academy-videos.yml.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from '@playwright/test';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d = null) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = (arg('--base') ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const LIMIT = Number(arg('--limit', '40'));
const MAX_MS = Number(arg('--max-minutes', '100')) * 60_000;
const FPS = Number(arg('--fps', '15'));
const OUT = arg('--out');
const t0 = Date.now();

function linkKey() {
  if (process.env.LINK_SIGNING_KEY) return process.env.LINK_SIGNING_KEY;
  const env = path.join(WEB, '.env.local');
  if (fs.existsSync(env)) {
    const m = /^LINK_SIGNING_KEY=(.*)$/m.exec(fs.readFileSync(env, 'utf8'));
    if (m) return m[1].trim().replace(/^["']|["']$/g, '');
  }
  throw new Error('LINK_SIGNING_KEY is not set');
}
const H = { authorization: `Bearer ${createHmac('sha256', linkKey()).update('carmacars-listing-worker-v1').digest('hex')}` };

// the look the videos are drawn with (video.ts LESSON_RENDER_VERSION): a video with an older look is made again
const VERSION = Number(/LESSON_RENDER_VERSION = (\d+)/.exec(fs.readFileSync(path.join(WEB, 'src/features/academy/video.ts'), 'utf8'))?.[1] ?? 1);
const list = await fetch(`${BASE}/api/jobs/academy-video?limit=${LIMIT}&version=${VERSION}`, { headers: H });
if (!list.ok) throw new Error(`The lesson list did not answer (${list.status})`);
const { lessons } = await list.json();
console.log(`${lessons.length} lesson${lessons.length === 1 ? '' : 's'} without a current video`);
if (!lessons.length) process.exit(0);

// the drawing code of the player, for the page
const bundle = await build({
  stdin: { contents: "import { drawLesson, timeline, lessonImages, LESSON_W, LESSON_H } from './src/features/academy/video.ts'; Object.assign(window, { __cc: { drawLesson, timeline, lessonImages, LESSON_W, LESSON_H } });", resolveDir: WEB, loader: 'ts' },
  bundle: true, format: 'iife', write: false, logLevel: 'error', alias: { '@': path.join(WEB, 'src') }
});
// the brand's fonts (web/src/fonts, the ones next/font serves), loaded before drawing
const FACES = [['Inter Display', 600, 'inter-display-600'], ['Inter Display', 700, 'inter-display-700'], ['Inter Display', 800, 'inter-display-800'],
  ['Inter', 400, 'inter-400'], ['Inter', 500, 'inter-500'], ['Inter', 600, 'inter-600'], ['Inter', 700, 'inter-600']];
const PAGE = `<!doctype html><meta charset="utf-8"><style>${FACES.map(([f, w, file]) => `@font-face { font-family: "${f}"; font-weight: ${w}; src: url(/__fonts/${file}.woff2) format("woff2"); }`).join('\n')}</style><body style="margin:0;background:#000"><canvas id="c"></canvas><script>${bundle.outputFiles[0].text}</script>
<script>
let L, tl, ctx, images = new Map();
window.__prep = async (lesson) => {
  await Promise.all(${JSON.stringify(FACES)}.map(([f, w]) => document.fonts.load(w + ' 20px "' + f + '"')));
  L = lesson; const c = document.getElementById('c'); c.width = __cc.LESSON_W; c.height = __cc.LESSON_H; ctx = c.getContext('2d');
  tl = __cc.timeline(L.scenes); images = new Map();
  await Promise.all(__cc.lessonImages(L.scenes).map((src) => new Promise((res) => { const im = new Image(); im.onload = () => { images.set(src, im); res(); }; im.onerror = () => res(); im.src = src; })));
  return { total: tl.total, images: images.size };
};
window.__frames = async (from, to, fps) => {
  const c = document.getElementById('c'); const out = [];
  for (let n = from; n < to; n++) {
    __cc.drawLesson(ctx, L.title, L.scenes, tl, Math.min(n / fps, tl.total - 0.001), images);
    out.push(c.toDataURL('image/jpeg', 0.9).slice(23));
  }
  return out;
};
</script>`;

// the page, and every other path from the site (the guide screenshots and pictures), on one local origin
const server = createServer(async (req, res) => {
  if (req.url === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(PAGE); return; }
  const font = /^\/__fonts\/([a-z0-9-]+)\.woff2$/.exec(req.url ?? '');
  if (font && fs.existsSync(path.join(WEB, 'src/fonts', `${font[1]}.woff2`))) { res.writeHead(200, { 'content-type': 'font/woff2' }); res.end(fs.readFileSync(path.join(WEB, 'src/fonts', `${font[1]}.woff2`))); return; }
  try {
    const r = await fetch(`${BASE}${req.url}`);
    res.writeHead(r.status, { 'content-type': r.headers.get('content-type') ?? 'application/octet-stream' });
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch { res.writeHead(502); res.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ args: ['--no-proxy-server', '--font-render-hinting=none'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => { console.error(`page error: ${e.message}`); process.exitCode = 1; });
await page.goto(`http://127.0.0.1:${server.address().port}/`);

const done = (p) => new Promise((ok, no) => p.on('close', (c) => (c === 0 ? ok() : no(new Error(`ffmpeg exited ${c}`)))));
let made = 0, failed = 0;
for (const l of lessons) {
  if (Date.now() - t0 > MAX_MS) { console.log('Time is up: the rest render on the next run'); break; }
  try {
    const { total, images } = await page.evaluate((x) => window.__prep(x), l);
    const frames = Math.ceil(total * FPS);
    const file = path.join(OUT ?? fs.mkdtempSync(path.join(process.env.RUNNER_TEMP ?? '/tmp', 'acv-')), `${l.lesson}.mp4`);
    const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', file], { stdio: ['pipe', 'inherit', 'inherit'] });
    const closed = done(ff);
    for (let n = 0; n < frames; n += 60) {
      const batch = await page.evaluate(([a, b, f]) => window.__frames(a, b, f), [n, Math.min(frames, n + 60), FPS]);
      for (const b64 of batch) if (!ff.stdin.write(Buffer.from(b64, 'base64'))) await new Promise((r) => ff.stdin.once('drain', r));
    }
    ff.stdin.end();
    await closed;
    const bytes = fs.readFileSync(file);
    if (OUT) { console.log(`${l.title}: ${total} s, ${(bytes.length / 1048576).toFixed(1)} MB, ${images} pictures, ${file}`); made++; continue; }
    const q = new URLSearchParams({ lesson: l.lesson, hash: l.hash, seconds: String(total), version: String(VERSION) });
    const r = await fetch(`${BASE}/api/jobs/academy-video?${q}`, { method: 'POST', headers: { ...H, 'content-type': 'video/mp4' }, body: bytes });
    const j = await r.json().catch(() => ({}));
    fs.rmSync(file, { force: true });
    if (!r.ok || !j.ok) throw new Error(j.message ?? `HTTP ${r.status}`);
    console.log(`${l.title}: ${total} s, ${(bytes.length / 1048576).toFixed(1)} MB, ${j.kept}`);
    made++;
  } catch (e) {
    failed++;
    console.error(`${l.title}: not made (${e instanceof Error ? e.message : e})`);
  }
}
await browser.close();
server.close();
console.log(`${made} made, ${failed} failed`);
if (failed && !made) process.exitCode = 1;
