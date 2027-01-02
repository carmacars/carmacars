// REQ-561, REQ-247: the staff-peak load test, run inside the website's container on the server (vps-ops, action load-test):
//   node - < scripts/diag/staff-load.mjs        env: ADMIN_ID (an active Admin's id; never printed)
// Phase 1: STAFF workers read the staff gate (door admin_read chat_counts, what every staff page reads) and the Leads list
// (admin_read sales_leads, All leads, REQ-716), in turn, alone for 30 s.
// Phase 2: the same, with PUBLIC visitors for 60 s, each making the calls a browser makes straight to the public API
// (web/src/lib/browser-rpc.ts) from a search to a price, 1 to 3 s apart. The page reads (fleet, seo_links and the like) are not
// here: only the website's server makes them, on its own pool, and Caddy refuses them from outside (@rest_other). Staff go to
// the staff pool (DB_STAFF_REST_URL) when the server has one, else the shared API.
// Pass: in phase 2 no call of staff or of a visitor is refused (no error, no pool timeout) and the staff p95 is under 3 s.
// Prints counts and milliseconds only. It only reads.
const STAFF = Number(process.env.STAFF_WORKERS || 20), PUBLIC = Number(process.env.PUBLIC_WORKERS || 60);
const direct = process.env.DB_STAFF_REST_URL;
const kong = process.env.PUBLIC_REST_URL || 'http://supabase-kong:8000/rest/v1';   // local test: PUBLIC_REST_URL
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, svc = process.env.SUPABASE_SERVICE_ROLE_KEY, admin = process.env.ADMIN_ID;
if (!anon || !svc || !admin) { console.log('missing keys or ADMIN_ID'); process.exit(2); }
const staffUrl = (direct ? direct.replace(/\/$/, '') : kong) + '/rpc/door';
const door = (p_name, p) => JSON.stringify({ p_user: admin, p_aal: '', p_call: 'admin_read', p_name, p });
const staffBodies = [door('chat_counts', {}), door('sales_leads', { limit: 50 })];
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const cars = await fetch(`${kong}/rpc/search_available`, { method: 'POST', headers: { apikey: anon, authorization: `Bearer ${anon}`, 'content-type': 'application/json' },
  body: JSON.stringify({ p_pickup: `${day(14)}T15:00:00Z`, p_return: `${day(17)}T15:00:00Z`, p_filters: {} }), signal: AbortSignal.timeout(30_000) }).then((r) => (r.ok ? r.json() : []), () => []);
if (!cars.length) { console.log('RESULT: FAIL (no car could be read from the public API)'); process.exit(1); }
/** One visitor's calls, in order: the cars free for the dates, a car's photos, calendar and extras, its price twice, the form, the chat. */
function visit() {
  const car = cars[Math.floor(Math.random() * cars.length)], from = 14 + Math.floor(Math.random() * 30);
  const dates = { p_pickup: `${day(from)}T15:00:00Z`, p_return: `${day(from + 3)}T15:00:00Z` }, price = ['quote_booking', { p_vehicle: car.vehicle_id, ...dates, p_options: {} }];
  return [['chat_greeting', { p_page: '/cars' }], ['search_available', { ...dates, p_filters: {} }], ['vehicle_photos_public', { p_slug: car.slug }],
    ['public_vehicle_calendar', { p_vehicle: car.vehicle_id, p_from: day(0), p_to: day(183) }], ['addons_for_car', { p_vehicle: car.vehicle_id, ...dates }], price,
    ['booking_car', { p_slug: car.slug }], ['car_type_prices', { ...dates, p_options: {}, p_type: 'suv' }], price, ['chat_poll', { p_token: 'load-test', p_after: 0 }], ['live_poll', { p_topics: ['load-test'] }]];
}

async function one(url, key, body) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { method: 'POST', headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(30_000) });
    // the whole body is never buffered (a fleet read is large and this runs inside the live website's container): at most
    // 8 KB is read, enough to name a pool error
    let text = '';
    if (r.body) { const rd = r.body.getReader(); const { value } = await rd.read(); if (value) text = new TextDecoder().decode(value.subarray(0, 8192)); await rd.cancel().catch(() => {}); }
    const code = r.ok ? 'ok' : (/PGRST003|acquiring connection/.test(text) ? 'pool' : String(r.status));
    return { ms: Date.now() - t0, code };
  } catch (e) { return { ms: Date.now() - t0, code: e?.name === 'TimeoutError' ? 'timeout30s' : 'network' }; }
}
async function worker(until, make, out, think) {
  while (Date.now() < until) { out.push(await one(...make())); await new Promise((r) => setTimeout(r, think())); }
}
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : 0; };
function sum(name, rows) {
  const c = {}; for (const r of rows) c[r.code] = (c[r.code] || 0) + 1;
  const ms = rows.map((r) => r.ms);
  console.log(`${name}: ${rows.length} calls, ${JSON.stringify(c)}, p50 ${q(ms, 0.5)} ms, p95 ${q(ms, 0.95)} ms, max ${Math.max(0, ...ms)} ms`);
  return { bad: rows.filter((r) => r.code !== 'ok').length, p95: q(ms, 0.95) };
}
async function phase(label, secs, withPublic) {
  const s = [], p = [], until = Date.now() + secs * 1000;
  const jobs = [], turn = [];
  for (let i = 0; i < STAFF; i++) jobs.push(worker(until, () => { const body = staffBodies[(turn[i] = (turn[i] || 0) + 1) % 2]; return [staffUrl, svc, body]; }, s, () => 150));
  if (withPublic) for (let i = 0; i < PUBLIC; i++) {
    // visitors are at different steps, as on the site
    let steps = visit().slice(i % 11);
    jobs.push(worker(until, () => { if (!steps.length) steps = visit(); const [fn, a] = steps.shift(); return [`${kong}/rpc/${fn}`, anon, JSON.stringify(a)]; }, p, () => 1000 + Math.random() * 2000));
  }
  await Promise.all(jobs);
  console.log(`== ${label}`);
  const a = sum('staff gate and Leads list', s);
  return { ...a, visitors: withPublic ? sum('visitors', p) : null };
}
console.log(`staff target: ${direct ? 'the staff pool (DB_STAFF_REST_URL)' : 'the shared API (no staff pool)'}; ${STAFF} staff workers, ${PUBLIC} visitors`);
const a = await phase('phase 1: staff alone, 30 s', 30, false);
const b = await phase('phase 2: staff with visitors, 60 s', 60, true);
const pass = b.bad === 0 && b.visitors.bad === 0 && b.p95 < 3000;
console.log(`RESULT: ${pass ? 'PASS' : 'FAIL'} (phase 2: ${b.bad} staff calls and ${b.visitors.bad} visitor calls refused or failed, staff p95 ${b.p95} ms; alone p95 ${a.p95} ms)`);
process.exit(pass ? 0 : 1);
