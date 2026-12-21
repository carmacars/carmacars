// REQ-763 (Dec 4): the staff portal with 100 tabs open at once. Run against a local stack (web/README.md: npm run db:up,
// npm run build, npm start) or any base URL with the local database:
//
//   node tests/load/staff-tabs.mjs [--base http://localhost:3000] [--staff 5] [--tabs 20] [--minutes 2] [--out file.json]
//
// It makes `staff` customer-service people (whose browsers ring), signs each in on their own browser (a Playwright
// context: its own cookies, Web Locks and BroadcastChannel) and opens `tabs` portal tabs each, all at once. One tab per
// browser is the one the person looks at; the others are hidden (document.visibilityState, as a real background tab).
// Twilio is replaced in the page by a stand-in (no real calls): the token request answers ring, the SDK is a fake Device
// that counts registrations and can be rung. Then, for `minutes`, it records every request the tabs make, while a
// probe opens a staff page every 5 seconds and times it. Last it rings each browser once and answers from a hidden tab.
// CHROMIUM=path uses that browser. Prints one JSON summary. No production data: the people and their rows are made here and removed at the end.

import { chromium } from 'playwright';
import postgres from 'postgres';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg('base', 'http://localhost:3000');
const STAFF = Number(arg('staff', '5'));
const TABS = Number(arg('tabs', '20'));
const MINUTES = Number(arg('minutes', '2'));
const OUT = arg('out', '');
const DB = process.env.DATABASE_URL ?? 'postgresql://postgres@127.0.0.1:54322/carmacars';
const PW = 'load test horse battery';
const PAGES = ['/staff', '/staff/leads', '/staff/bookings', '/staff/requests', '/staff/messages', '/staff/schedule', '/staff/calendar', '/staff/visitors', '/staff/today', '/staff/alerts'];

const hash = (pw) => { const s = randomBytes(16); return `scrypt$${s.toString('base64')}$${scryptSync(pw, s, 64).toString('base64')}`; };
const sql = postgres(DB, { max: 2, onnotice: () => {} });

// the stand-in Twilio SDK and the tab's visibility, set before any page script runs
const INIT = `(() => {
  const hidden = () => (window.name || '').startsWith('lt-hidden');
  Object.defineProperty(document, 'visibilityState', { get: () => (hidden() ? 'hidden' : 'visible') });
  Object.defineProperty(document, 'hidden', { get: () => hidden() });
  window.__lt = { registered: 0, calls: [] };
  class Call {
    constructor() { this.h = {}; this.customParameters = new Map([['who', 'Load Test Caller']]); this.accepted = 0; }
    on(e, f) { (this.h[e] ||= []).push(f); }
    emit(e, ...a) { for (const f of this.h[e] || []) f(...a); }
    accept() { this.accepted++; window.__lt.accepted = (window.__lt.accepted || 0) + 1; this.emit('accept'); }
    reject() { this.emit('reject'); } disconnect() { this.emit('disconnect'); } mute() {} isMuted() { return false; } sendDigits() {}
  }
  class Device {
    constructor() { this.h = {}; window.__lt.device = this; }
    on(e, f) { (this.h[e] ||= []).push(f); }
    async register() { window.__lt.registered++; }
    async unregister() {} destroy() {} updateToken() {}
    async connect() { return new Call(); }
    ring() { const c = new Call(); window.__lt.calls.push(c); for (const f of this.h.incoming || []) f(c); return true; }
  }
  window.Twilio = { Device };
})();`;

async function mkStaff(i) {
  const id = randomUUID(); const email = `load.${Date.now()}.${i}.${randomBytes(2).toString('hex')}@example.test`;
  await sql`insert into local_auth.users (id, email, password_hash) values (${id}, ${email}, ${hash(PW)})`;
  await sql`insert into users (id, email, full_name) values (${id}, ${email}, ${`Load Tester ${i}`})`;
  await sql`insert into user_roles (user_id, role) values (${id}, 'va')`;
  await sql`insert into staff_profiles (user_id, staff_type, va_function) values (${id}, 'va', 'cs')`;
  return { id, email };
}

const kind = (u) => {
  const p = new URL(u);
  if (p.pathname === '/api/staff/phone') return p.search.includes('voice_token') ? 'voice_token' : 'phone_api';
  if (p.pathname.startsWith('/api/rpc/live_poll') || p.pathname.endsWith('/rpc/live_poll')) return 'live_poll';
  if (p.pathname.startsWith('/_next/static') || p.pathname.startsWith('/vendor') || /\.(css|js|woff2?|png|svg|jpg|webp|ico)$/.test(p.pathname)) return 'static';
  if (p.search.includes('_rsc=')) return 'rsc_refresh';
  if (p.pathname.startsWith('/api/')) return `api ${p.pathname}`;
  return 'page';
};

const pct = (a, q) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

const browser = await chromium.launch({ args: ['--no-proxy-server'], ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) });
const people = [];
const summary = { base: BASE, staff: STAFF, tabsPerStaff: TABS, tabs: STAFF * TABS, minutes: MINUTES };
try {
  for (let i = 0; i < STAFF; i++) people.push(await mkStaff(i));
  const counts = {};
  const presence = [];
  let recording = false;
  const ctxs = [];
  for (const p of people) {
    const c = await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 800 } });
    await c.addInitScript(INIT);
    // the stand-in token: Twilio is not configured locally; ring: true so every rule of the ringing phone runs
    await c.route('**/api/staff/phone?what=voice_token', (r) => r.fulfill({ json: { ok: true, token: 'load-test', ring: true, ttl: 3600 } }));
    await c.route('**/api/staff/phone', async (r) => {
      const b = r.request().postDataJSON?.() ?? {};
      if (b.action === 'voice_presence') { presence.push({ who: p.id, ...b }); return r.fulfill({ json: { ok: true, ring: true } }); }
      return r.continue();
    });
    c.on('request', (q) => { if (recording) { const k = kind(q.url()); counts[k] = (counts[k] ?? 0) + 1; } });
    const pg = await c.newPage();
    await pg.goto('/sign-in');
    await pg.getByRole('button', { name: 'Necessary only' }).first().click({ timeout: 5000 }).catch(() => {});
    await pg.locator('input[type="email"]').fill(p.email);
    await pg.locator('input[type="password"]').fill(PW);
    await pg.getByRole('button', { name: 'Sign in' }).click();
    await pg.waitForURL((u) => u.pathname.startsWith('/staff'), { timeout: 60_000 });
    ctxs.push({ c, p, first: pg });
  }

  // every tab at once: the first tab of each browser is the one looked at, the rest hidden
  recording = true;
  const loads = [];
  const failures = [];
  const t0 = Date.now();
  await Promise.all(ctxs.map(async (x) => {
    x.tabs = [x.first];
    const opened = await Promise.all(Array.from({ length: TABS - 1 }, async (_, k) => {
      const pg = await x.c.newPage();
      await pg.addInitScript(() => { window.name = 'lt-hidden'; });
      const path = PAGES[(k + 1) % PAGES.length];
      const s = Date.now();
      const r = await pg.goto(path, { timeout: 120_000 }).catch((e) => { failures.push(`${path}: ${String(e).slice(0, 120)}`); return null; });
      loads.push(Date.now() - s);
      if (r && r.status() >= 500) failures.push(`${path}: HTTP ${r.status()}`);
      return pg;
    }));
    x.tabs.push(...opened);
    await x.first.goto('/staff');
  }));
  summary.openAll = { seconds: Math.round((Date.now() - t0) / 100) / 10, pageLoadMs: { p50: pct(loads, 0.5), p95: pct(loads, 0.95), max: pct(loads, 1) }, failures };

  // steady state: what 100 open tabs ask of the server, and a probe page timed every 5 s
  for (const k of Object.keys(counts)) delete counts[k];
  presence.length = 0;
  const probe = await (await browser.newContext({ baseURL: BASE, storageState: await ctxs[0].c.storageState() })).newPage();
  const probes = []; const probeFail = [];
  const end = Date.now() + MINUTES * 60_000;
  // a change on the person's own live topic every 10 s, as alerts arriving on a busy day
  const bump = async () => {
    for (const p of people) await sql`insert into app.live_versions (topic, ver, at) values (app.live_topic(${'user:' + p.id}), 1, now())
      on conflict (topic) do update set ver = app.live_versions.ver + 1, at = now()`.catch((e) => { summary.bumpError = String(e).slice(0, 160); });
  };
  const bumper = setInterval(() => { void bump(); }, 10_000);
  while (Date.now() < end) {
    const s = Date.now();
    const r = await probe.goto('/staff/leads', { timeout: 60_000 }).catch(() => null);
    if (!r || r.status() >= 500) probeFail.push(r ? r.status() : 'timeout'); else probes.push(Date.now() - s);
    await new Promise((res) => setTimeout(res, 5000));
  }
  clearInterval(bumper);
  const per = (n) => Math.round((n / MINUTES) * 10) / 10;
  summary.steady = {
    requestsPerMinute: Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, per(v)])),
    presencePerMinute: per(presence.length),
    probeLeadsPageMs: { n: probes.length, p50: pct(probes, 0.5), p95: pct(probes, 0.95), max: pct(probes, 1), failures: probeFail }
  };

  // the phone: registrations per browser, then a call rung in each browser and answered from a hidden tab
  const phone = [];
  for (const x of ctxs) {
    const regs = await Promise.all(x.tabs.map((t) => t.evaluate(() => window.__lt.registered).catch(() => 0)));
    const ringer = x.tabs.find((_, i) => regs[i] > 0);
    const rung = ringer ? await ringer.evaluate(() => window.__lt.device.ring()) : false;
    await new Promise((r) => setTimeout(r, 500));
    const showing = await Promise.all(x.tabs.map((t) => t.locator('[data-testid="voice-dock"][data-phase="ringing_in"]').count().catch(() => 0)));
    // answer in a tab that does not hold the phone (the browser's lead may be any tab)
    const other = x.tabs.find((t, i) => t !== ringer && showing[i] > 0);
    let answered = false;
    if (other) {
      await other.getByTestId('voice-answer').click({ timeout: 5000 }).catch(() => {});
      await new Promise((r) => setTimeout(r, 800));
      answered = ringer ? (await ringer.evaluate(() => window.__lt.accepted || 0)) > 0 : false;
    }
    const notShowing = x.tabs.filter((_, i) => !showing[i]).map((t) => new URL(t.url()).pathname);
    phone.push({ notShowing, tabs: x.tabs.length, registered: regs.reduce((a, b) => a + b, 0), tabsShowingTheCall: showing.filter(Boolean).length, rung, answeredFromAnotherTab: answered });
  }
  summary.phone = phone;
} finally {
  await browser.close();
  for (const p of people) {
    await sql`delete from voice_presence where user_id = ${p.id}`.catch(() => {});
    await sql`delete from staff_profiles where user_id = ${p.id}`.catch(() => {});
    await sql`delete from user_roles where user_id = ${p.id}`.catch(() => {});
  }
  await sql.end();
}
const text = JSON.stringify(summary, null, 2);
if (OUT) writeFileSync(OUT, text);
console.log(text);
