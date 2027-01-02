// REQ-1323: the finger of sim-devices.mjs, one per kind of device. Each has the same few moves: poses (how the device is held),
// swipe, tap, press (a control by its name), seen, shot, and start (the app, for one person).
//   duo          the iPhone Duo: duoctl (github.com/skarol/duoctl), which folds and opens it and touches the screen that is on
//   phone, pad   an Xcode UI test that waits for steps (gestures/Gestures.swift)
//   web          the app's web export in Chromium on Linux: tries this check itself before a Mac is asked for
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { sim, sleep } from './sim-app.mjs';

const APP = 'ca.carmacars.app';
const start = (udid) => async ({ url, email, password, more = [] }) => {
  const who = [...(email ? ['-tourEmail', email, '-tourPassword', password] : []), ...more];
  const pid = sim('launch', '--terminate-running-process', udid, APP, '-tourUrl', url, ...who).trim().split(' ').pop();
  return { alive: () => spawnSync('ps', ['-p', pid]).status === 0, stack: () => { const s = spawnSync('sample', [pid, '2', '-mayDie'], { encoding: 'utf8', timeout: 60000 }).stdout ?? ''; const i = s.indexOf('Call graph'); return s.slice(i, i + 6000); } };
};

async function duo(udid) {
  const ctl = (...a) => execFileSync(process.env.DUOCTL, ['-d', udid, ...a.map(String)], { encoding: 'utf8', timeout: 90000 });
  // Apple's device service sometimes does not know a Simulator that runs for minutes already (twice on Dec 25): started again it does
  for (let i = 1; ; i++) try { ctl('state'); break; } catch (e) { if (i > 24) throw e; if (i % 6 === 0) spawnSync('sudo', ['pkill', '-f', 'CoreDeviceService']); spawnSync('xcrun', ['devicectl', 'list', 'devices'], { timeout: 60000 }); await sleep(8000); }
  let open = false;
  return {
    start: start(udid), first: 'folded', rail: true,
    poses: {
      // a page full of photos folds later than the tool waits on a busy Mac (Cars, each run): the app was fine seconds after
      folded: async () => { if (open) try { ctl('close'); } catch (e) { if (!/cover screen did not become active/.test(String(e.message))) throw e; await sleep(10000); ctl('close'); } open = false; ctl('rotate', 'portrait'); },
      open: async () => { if (!open) ctl('open'); open = true; ctl('rotate', 'landscape'); },
      'open-turned': async () => { if (!open) ctl('open'); open = true; ctl('rotate', 'portrait'); }
    },
    async size() { const [w, h] = JSON.parse(ctl('state')).sizePoints; return { w, h }; },
    async swipe(x1, y1, x2, y2) { ctl('swipe', x1, y1, x2, y2, '--duration', '0.35'); },
    async tap(x, y) { ctl('tap', x, y); },
    async press() { return false; },
    async seen() { return null; }, // its inner screen cannot be read; the page behind and the picture tell
    // App Store Connect and the picture branch take a JPEG: the inner screen's picture has an alpha channel
    async shot(file) { const png = `${file}.png`; for (let i = 0; ; i++) try { ctl('screenshot', png); break; } catch (e) { if (i > 3) throw e; await sleep(4000); } execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '70', '-Z', '1500', png, '--out', file], { stdio: 'ignore' }); rmSync(png); },
    async stop() {}
  };
}

export async function touch(udid) {
  const dir = path.join(import.meta.dirname, 'gestures'); let give = null; let said = () => {}; const queue = [];
  const server = createServer((req, res) => { let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => { const r = JSON.parse(b || '{}'); if (!r.ready) said(r); if (queue.length) { const q = queue.shift(); said = q.done; res.end(JSON.stringify(q.step)); } else give = res; }); }).listen(4603);
  const step = (s) => new Promise((done, fail) => {
    const t = setTimeout(() => { const i = queue.findIndex((q) => q.step === s); if (i >= 0) queue.splice(i, 1); fail(new Error(`the Xcode test did not answer "${s.do}" in 90 s`)); }, 90000); const end = (r) => { clearTimeout(t); done(r); };
    if (give) { const res = give; give = null; said = end; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(s)); } else queue.push({ step: s, done: end });
  });
  const project = ['-project', 'Gestures.xcodeproj', '-scheme', 'Gestures', '-destination', `id=${udid}`, '-derivedDataPath', '../../build/gestures', 'CODE_SIGN_IDENTITY=-'];
  execFileSync('xcodegen', ['-q'], { cwd: dir, stdio: 'inherit' });
  execFileSync('xcodebuild', ['build-for-testing', '-quiet', ...project], { cwd: dir, stdio: 'inherit' });
  // a step that fails ends the Xcode test: it is started again (the owner's film lost 35 of 39 screens to one question of iOS)
  let test; let over = false; let runs = 0;
  const launch = () => { runs++; give = null; test = spawn('xcodebuild', ['test-without-building', ...project], { cwd: dir, stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, TEST_RUNNER_STEPS: 'http://localhost:4603' } }); test.on('exit', () => { if (!over && runs < 10) launch(); }); };
  launch();
  for (let i = 0; i < 300 && !give; i++) await sleep(1000);
  if (!give) throw new Error('the Xcode test did not start in 5 minutes');
  return {
    start: start(udid), first: 'upright', rail: false,
    poses: { upright: () => step({ do: 'rotate', to: 'portrait' }), side: () => step({ do: 'rotate', to: 'landscape' }) },
    size: () => step({ do: 'size' }), swipe: (x1, y1, x2, y2) => step({ do: 'swipe', x1, y1, x2, y2 }), tap: (x, y) => step({ do: 'tap', x, y }),
    press: async (c) => (await step({ do: 'press', ...c })).ok, pressAt: (c) => step({ do: 'press', ...c }), place: (label, id) => step({ do: 'place', label, id }), seen: async (id) => (await step({ do: 'seen', id })).ok,
    type: (text) => step({ do: 'type', text }), allow: () => step({ do: 'allow' }), home: () => step({ do: 'home' }), banner: async (has, file) => { const r = await step({ do: 'banner', has, file: path.resolve(file) }); return r.ok && (r.late ? 'late' : 'tapped'); }, clear: (all) => step({ do: 'clear', all: !!all }), control: (has) => step({ do: 'control', has }), there: async (has) => (await step({ do: 'there', has })).ok, tree: async () => (await step({ do: 'tree' })).tree, photos: (n, file) => step({ do: 'photos', n, file: path.resolve(file) }), shot: (file) => step({ do: 'shot', file: path.resolve(file) }),
    async stop() { over = true; await Promise.race([step({ do: 'end' }), sleep(3000)]); test.kill(); server.close(); server.closeAllConnections(); }
  };
}

async function web(app) {
  const { chromium } = createRequire(import.meta.url)('playwright'); const browser = await chromium.launch(); let page; let cdp;
  const set = (width, height, i) => async () => { await page.setViewportSize({ width, height }); await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, right: 0, bottom: 34, left: 0, ...i } }); await sleep(400); };
  const send = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const vis = (c) => (c.id ? page.getByTestId(c.id) : page.getByLabel(c.label, { exact: true })).filter({ visible: true }).last();
  return {
    first: 'folded', rail: true, poses: { folded: () => set(466, 678, { right: 84 })(), open: () => set(951, 669, { right: 84 })(), 'open-turned': () => set(669, 951, { top: 82 })() },
    // what src/ui/tour.ts does inside the real app
    async start({ url, email, password }) {
      await page?.context().close(); page = await (await browser.newContext({ isMobile: true, hasTouch: true, viewport: { width: 466, height: 678 } })).newPage(); cdp = await page.context().newCDPSession(page); await this.poses.folded();
      const mine = page;
      void (async () => {
        await mine.goto(email ? `${app}/sign-in` : `${app}/`);
        if (email) { await mine.locator('input[type=email]').first().fill(email); await mine.locator('input[type=password]').first().fill(password); await mine.getByTestId('submit').click(); await mine.waitForFunction(() => !location.pathname.includes('sign-in')); }
        // a row that moves sideways holds an up and down drag only in a browser
        await mine.addStyleTag({ content: '*{touch-action:auto !important}' });
        await sleep(1500); let note = email ? 'signed in' : 'signed out';
        for (;;) {
          const n = await (await fetch(`${url}/next`, { method: 'POST', body: JSON.stringify({ note }) })).json();
          if (n.hold) continue;
          if (n.where) { note = `at ${new URL(mine.url()).pathname}`; continue; }
          if (!n.path) return;
          await mine.evaluate((to) => { history.pushState({}, '', to); dispatchEvent(new PopStateEvent('popstate', { state: {} })); }, n.path.replace(/^app:/, ''));
          await sleep(900); await mine.waitForLoadState('networkidle', { timeout: 25000 }).catch(() => {}); note = 'shown';
        }
      })().catch(() => {});
      return { alive: () => !mine.isClosed(), stack: () => '' };
    },
    async size() { const v = page.viewportSize(); return { w: v.width, h: v.height }; },
    async swipe(x1, y1, x2, y2) { await send('touchStart', x1, y1); for (let i = 1; i <= 20; i++) { await send('touchMove', x1 + ((x2 - x1) * i) / 20, y1 + ((y2 - y1) * i) / 20); await sleep(16); } await send('touchEnd'); await sleep(300); },
    async tap(x, y) { await page.touchscreen.tap(x, y); }, async press(c) { if (!await vis(c).count()) return false; await vis(c).tap(); return true; },
    async seen(id) { return await vis({ id }).count() > 0; }, async shot(file) { await page.screenshot({ path: file, type: 'jpeg', quality: 60 }); }, async stop() { await browser.close(); }
  };
}

export const finger = (kind, udid) => (kind === 'duo' ? duo(udid) : kind === 'web' ? web(udid) : touch(udid));
