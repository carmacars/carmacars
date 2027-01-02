// The PostgREST call against a mocked fetch: the headers for each role, the body, null for void, errors.
//   node --test --experimental-strip-types src/lib/db/postgrest.test.ts   (npm run test:unit)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withPeek } from '../../features/messenger/model.ts';
import { gaveUpWhere, directRest, Lane, postgrestRpc, RpcError, withBuildRetry } from './postgrest.ts';

const T = { url: 'https://p.supabase.co/', anonKey: 'anon', serviceKey: 'service' };
function mock(status: number, body: string) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => { calls.push({ url: String(url), init: init ?? {} }); return new Response(status === 204 ? null : body, { status }); }) as typeof fetch;
  return { f, calls };
}
const h = (init: RequestInit) => init.headers as Record<string, string>;

test('anonymous call: anon key in both headers, args as the JSON body', async () => {
  const m = mock(200, '{"a":1}');
  assert.deepEqual(await postgrestRpc(m.f, T, 'car_page', { p_slug: 'x' }, { role: 'anon' }), { a: 1 });
  assert.equal(m.calls[0]!.url, 'https://p.supabase.co/rest/v1/rpc/car_page');
  assert.equal(m.calls[0]!.init.method, 'POST');
  assert.equal(h(m.calls[0]!.init).apikey, 'anon');
  assert.equal(h(m.calls[0]!.init).Authorization, 'Bearer anon');
  assert.equal(m.calls[0]!.init.body, '{"p_slug":"x"}');
  assert.equal(m.calls[0]!.init.cache, undefined);
});
test('signed-in call carries the session token; service role its key', async () => {
  const m = mock(200, 'null');
  await postgrestRpc(m.f, T, 'my_notifications', {}, { role: 'authenticated', accessToken: 'jwt' });
  await postgrestRpc(m.f, T, 'door', {}, { role: 'service_role' });
  assert.equal(h(m.calls[0]!.init).Authorization, 'Bearer jwt');
  assert.equal(h(m.calls[0]!.init).apikey, 'anon');
  assert.equal(h(m.calls[1]!.init).Authorization, 'Bearer service');
  assert.equal(h(m.calls[1]!.init).apikey, 'service');
});
test('REQ-1523: a call made while viewing as somebody is a GET, which PostgREST runs read only', async () => {
  const m = mock(200, '1');
  await postgrestRpc(m.f, T, 'server_msg_owner', { p_user: 'u1', p_call: 'thread', p: { peek: true }, p_ids: ['a', 'b"c'], p_none: null, p_n: 0 }, { role: 'service_role', readOnly: true });
  const u = new URL(m.calls[0]!.url);
  assert.deepEqual([m.calls[0]!.init.method, m.calls[0]!.init.body, m.calls[0]!.init.cache], ['GET', undefined, 'no-store']);
  assert.deepEqual(Object.fromEntries(u.searchParams), { p_user: 'u1', p_call: 'thread', p: '{"peek":true}', p_ids: '{"a","b\\"c"}', p_n: '0' });
});
test('REQ-1523: only an Admin\'s view leaves a conversation unread; a person who asks for it is not listened to', () => {
  assert.deepEqual(withPeek({ viewing: false }, 'thread', { booking: 'b', peek: true }), { booking: 'b', peek: false });
  assert.deepEqual(withPeek({ viewing: true }, 'thread', { booking: 'b' }), { booking: 'b', peek: true });
});
test('null and void results', async () => {
  assert.equal(await postgrestRpc(mock(200, 'null').f, T, 'f', {}, { role: 'anon' }), null);
  assert.equal(await postgrestRpc(mock(204, '').f, T, 'f', {}, { role: 'anon' }), null);
});
test('a database error keeps its message, code and hint', async () => {
  const m = mock(401, '{"code":"42501","details":null,"hint":"x","message":"permission denied for function admin_gate"}');
  await assert.rejects(postgrestRpc(m.f, T, 'admin_gate', {}, { role: 'anon' }), (e: unknown) => e instanceof RpcError && e.code === '42501' && e.hint === 'x' && /permission denied/.test(e.message));
});
test('service role without its key is refused before any request', async () => {
  const m = mock(200, '1');
  await assert.rejects(postgrestRpc(m.f, { url: T.url, anonKey: 'a' }, 'door', {}, { role: 'service_role' }));
  assert.equal(m.calls.length, 0);
});

test('build: a statement timeout (57014) is tried again with a growing wait; at run time it is not', async () => {
  let n = 0;
  const waits: number[] = [];
  const flaky = async () => { n++; if (n < 3) throw new RpcError('canceling statement due to statement timeout', '57014', undefined, 500); return 'hub'; };
  assert.equal(await withBuildRetry(flaky, { building: true, sleep: async (ms) => { waits.push(ms); } }), 'hub');
  assert.equal(n, 3);
  assert.deepEqual(waits, [1500, 3000]);
  n = 0;
  await assert.rejects(withBuildRetry(flaky, { building: false, sleep: async () => {} }), /statement timeout/);
  assert.equal(n, 1);
});
test('build: a refusal (42501) or a missing row is never tried again; five timeouts in a row still fail', async () => {
  let n = 0;
  await assert.rejects(withBuildRetry(async () => { n++; throw new RpcError('permission denied', '42501', undefined, 403); }, { building: true, sleep: async () => {} }), /permission/);
  assert.equal(n, 1);
  n = 0;
  await assert.rejects(withBuildRetry(async () => { n++; throw new RpcError('timeout', '57014', undefined, 500); }, { building: true, sleep: async () => {} }), /timeout/);
  assert.equal(n, 5);
});

test('run time: an error from before the statement ran (schema cache reload, no connection) is tried for about 7.5 s (REQ-1059)', async () => {
  for (const code of ['PGRST002', 'PGRST001', '53300', '08006', '57P01']) {
    let n = 0; const waits: number[] = [];
    // Dec 13 01:56:57 UTC: the schema cache reload outlasted three tries in 0.9 s; five failures in a row now still end well
    const flaky = async () => { n++; if (n < 6) throw new RpcError('Could not query the database for the schema cache. Retrying.', code, undefined, 503); return 'car'; };
    assert.equal(await withBuildRetry(flaky, { building: false, sleep: async (ms) => { waits.push(ms); } }), 'car');
    assert.equal(n, 6);
    assert.deepEqual(waits, [300, 600, 1200, 2400, 3000]);
  }
  let n = 0;
  const down = async () => { n++; throw new RpcError('schema cache', 'PGRST002', undefined, 503); };
  await assert.rejects(withBuildRetry(down, { building: false, sleep: async () => {} }), /schema cache/);
  assert.equal(n, 6);
});
test('run time: a timeout, a refusal or a network error is not repeated', async () => {
  for (const e of [new RpcError('timeout', '57014', undefined, 500), new RpcError('denied', '42501', undefined, 401), new TypeError('fetch failed'), new RpcError('bad gateway', undefined, undefined, 502)]) {
    let n = 0;
    await assert.rejects(withBuildRetry(async () => { n++; throw e; }, { building: false, sleep: async () => {} }));
    assert.equal(n, 1);
  }
});

test('0106: a deadline gives up on a hanging call with the statement-timeout code, and it is not tried again at run time', async () => {
  const { DEADLINE_CODE, didNotRun } = await import('./postgrest.ts');
  let calls = 0;
  const hang = (async (_u: string | URL | Request, init?: RequestInit) => {
    calls++;
    return new Promise<Response>((_r, reject) => { init?.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted', 'TimeoutError'))); });
  }) as typeof fetch;
  const t0 = Date.now();
  // (AbortSignal.timeout's timer does not hold Node's event loop; the app's own call runs inside a request)
  const ac = new AbortController(); setTimeout(() => ac.abort(new DOMException('timeout', 'TimeoutError')), 50);
  const signal = ac.signal;
  const run = () => postgrestRpc(hang, T, 'car_page', {}, { role: 'anon' }, signal);
  await assert.rejects(withBuildRetry(run, { building: false, sleep: async () => {} }), (e: unknown) => e instanceof RpcError && e.code === DEADLINE_CODE && /busy/.test(e.message));
  assert.ok(Date.now() - t0 < 5000, 'gave up fast'); // 50 ms timer; generous so a loaded machine never fails it (calls === 1 is the real check)
  assert.equal(calls, 1, 'not repeated');
  assert.equal(didNotRun(new RpcError('x', DEADLINE_CODE)), false);
  // an already spent deadline does not even send the call
  await assert.rejects(postgrestRpc(hang, T, 'car_page', {}, { role: 'anon' }, signal), (e: unknown) => e instanceof RpcError && e.code === DEADLINE_CODE);
  assert.equal(calls, 1);
  // without a deadline the call is as before
  assert.deepEqual(await postgrestRpc(mock(200, '{"a":1}').f, T, 'car_page', {}, { role: 'anon' }), { a: 1 });
});

test('r27b: a gateway answer ("error code: 504", an HTML page) becomes a sentence, never the raw text', async () => {
  for (const body of ['error code: 504', '<!DOCTYPE html><html><body>502 Bad Gateway</body></html>', '']) {
    const f = (async () => new Response(body, { status: 504 })) as unknown as typeof fetch;
    await assert.rejects(postgrestRpc(f, { url: 'https://db.example.test', anonKey: 'a' }, 'x', {}, { role: 'anon' }),
      (e: Error) => /did not answer in time \(HTTP 504\)/.test(e.message) && !/error code/.test(e.message));
  }
});

test('REQ-561: staff calls choose the staff pool; public page reads stay on the public one', async () => {
  const { staffPool } = await import('./postgrest.ts');
  assert.equal(staffPool('door', 'service_role', { p_user: 'u' }), true);
  assert.equal(staffPool('my_roles', 'service_role', {}), true);
  assert.equal(staffPool('server_twilio_browser_call_start', 'service_role', { p: {} }), true);
  assert.equal(staffPool('server_voice_presence', 'service_role', {}), true);
  assert.equal(staffPool('my_notifications', 'authenticated', {}), true);
  assert.equal(staffPool('server_request_failures', 'service_role', { p_by: 'u' }), true);
  for (const fn of ['fleet', 'vehicle_tier_page', 'place_hub', 'seo_links']) assert.equal(staffPool(fn, 'anon', { p_slug: 'x' }), false);
  for (const fn of ['sitemap_read', 'server_error_log']) assert.equal(staffPool(fn, 'service_role', { p: {} }), false);
  // REQ-247 (BR-463): an Admin's offer or any other write made as the service role goes to the staff pool too
  for (const fn of ['server_offer_send', 'server_booking_change', 'server_request_update', 'server_twilio_inbound']) assert.equal(staffPool(fn, 'service_role', { p: {} }), true, fn);
});

test('REQ-561: the staff pool is PostgREST itself (no /rest/v1); a full pool (PGRST003) is not tried again at run time', async () => {
  const { didNotRun, neverReached } = await import('./postgrest.ts');
  const m = mock(200, 'null');
  await postgrestRpc(m.f, { ...T, url: 'http://carmacars-rest-staff:3000', direct: true }, 'door', {}, { role: 'service_role' });
  assert.equal(m.calls[0]!.url, 'http://carmacars-rest-staff:3000/rpc/door');
  assert.equal(didNotRun(new RpcError('Timed out acquiring connection from connection pool.', 'PGRST003')), false);
  assert.equal(didNotRun(new RpcError('schema cache', 'PGRST002')), true);
  let calls = 0;
  const full = (async () => { calls++; return new Response('{"code":"PGRST003","message":"Timed out acquiring connection from connection pool."}', { status: 504 }); }) as unknown as typeof fetch;
  await assert.rejects(withBuildRetry(() => postgrestRpc(full, T, 'door', {}, { role: 'service_role' }), { building: false, sleep: async () => {} }), (e: unknown) => e instanceof RpcError && e.code === 'PGRST003');
  assert.equal(calls, 1, 'not repeated');
  // only a call that never left (no such host, refused) may go to the public API instead
  const refused = new TypeError('fetch failed', { cause: Object.assign(new Error('x'), { code: 'ECONNREFUSED' }) });
  const reset = new TypeError('fetch failed', { cause: Object.assign(new Error('x'), { code: 'ECONNRESET' }) });
  assert.equal(neverReached(refused), true);
  assert.equal(neverReached(new TypeError('fetch failed', { cause: Object.assign(new Error('x'), { code: 'ENOTFOUND' }) })), true);
  assert.equal(neverReached(reset), false);
  assert.equal(neverReached(new RpcError('x', 'PGRST003')), false);
});

// REQ-1059: a call that never reached the API, or a plan that failed before it ran (42P13 after a migration), is
// tried again at run time; a connection that broke after sending is not (a write could run twice)
test('a refused connection and a stale plan are tried again at run time; a reset is not', async () => {
  const { didNotRun } = await import('./postgrest.ts');
  const refused = new TypeError('fetch failed', { cause: Object.assign(new Error('x'), { code: 'ECONNREFUSED' }) });
  const reset = new TypeError('fetch failed', { cause: Object.assign(new Error('x'), { code: 'ECONNRESET' }) });
  assert.equal(didNotRun(refused), true);
  assert.equal(didNotRun(reset), false);
  assert.equal(didNotRun(new RpcError('return type mismatch in function declared to return program_settings', '42P13')), true);
  assert.equal(didNotRun(new RpcError('terminating connection due to administrator command', '57P01')), true);
  let calls = 0;
  const flaky = (async () => { calls++; if (calls === 1) throw refused; return new Response('1', { status: 200 }); }) as unknown as typeof fetch;
  assert.equal(await withBuildRetry(() => postgrestRpc(flaky, T, 'place_hub', {}, { role: 'anon' }), { building: false, sleep: async () => {} }), 1);
  assert.equal(calls, 2);
});

// REQ-847: the public lane lets at most `size` calls reach the database; the rest wait their turn or give up as busy
test('the public lane holds calls past its size and lets the next one in as each ends', async () => {
  const lane = new Lane(2, 1_000);
  let running = 0, most = 0;
  const work = async () => { running++; most = Math.max(most, running); await new Promise((r) => setTimeout(r, 20)); running--; return 'ok'; };
  const out = await Promise.all(Array.from({ length: 6 }, () => lane.run('fleet', work)));
  assert.deepEqual(out, Array(6).fill('ok'));
  assert.equal(most, 2);
  assert.equal(lane.inUse, 0);
  assert.equal(lane.waiting, 0);
});
test('a call that waits past its deadline gives up as busy without running, and frees nothing it never took', async () => {
  const lane = new Lane(1, 30);
  let release!: () => void;
  const first = lane.run('fleet', () => new Promise<void>((r) => { release = r; }));
  let ran = false;
  await assert.rejects(lane.run('place_hub', async () => { ran = true; }), (e: unknown) => e instanceof RpcError && e.code === '57014' && /place_hub gave up: the database is busy/.test(e.message));
  const ac = new AbortController();
  const aborted = lane.run('site_facts', async () => { ran = true; }, ac.signal);
  ac.abort();
  await assert.rejects(aborted, (e: unknown) => e instanceof RpcError && e.code === '57014');
  assert.equal(ran, false);
  assert.equal(lane.waiting, 0);
  release(); await first;
  assert.equal(lane.inUse, 0);
  assert.equal(await lane.run('fleet', async () => 'again'), 'again');
});
test('a failed call gives its turn back', async () => {
  const lane = new Lane(1, 1_000);
  await assert.rejects(lane.run('fleet', async () => { throw new Error('boom'); }), /boom/);
  assert.equal(lane.inUse, 0);
});

test('REQ-1079: the website never asks for the SEO snapshot refresh (12 s, over the API limit; pg_cron does it)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../../server/seo-job.ts', import.meta.url), 'utf8');
  assert.equal(/rpc\(\s*'server_seo_snapshots'/.test(src), false);
});

// REQ-1059 (Dec 19): a deploy's Caddy reload reset the site's connections to the public API ("fetch failed", 4z17)
test('REQ-1059: calls go to the server\'s own PostgREST past Caddy; staff calls to the staff pool; never while building', async () => {
  const { readFileSync } = await import('node:fs');
  const env = { DB_REST_URL: 'http://supabase-rest:3000', DB_STAFF_REST_URL: 'http://carmacars-rest-staff:3000' };
  assert.deepEqual(directRest('public', false, env), { url: 'http://supabase-rest:3000', name: 'DB_REST_URL' });
  assert.deepEqual(directRest(undefined, false, env), { url: 'http://supabase-rest:3000', name: 'DB_REST_URL' });
  assert.deepEqual(directRest('staff', false, env), { url: 'http://carmacars-rest-staff:3000', name: 'DB_STAFF_REST_URL' });
  assert.deepEqual(directRest('staff', false, { DB_REST_URL: env.DB_REST_URL }), { url: 'http://supabase-rest:3000', name: 'DB_REST_URL' });
  assert.equal(directRest('public', true, env), undefined);
  assert.equal(directRest('public', false, {}), undefined);
  const sh = readFileSync(new URL('../../../../scripts/deploy/web-vps-remote.sh', import.meta.url), 'utf8');
  assert.match(sh, /own='http:\/\/supabase-rest:3000'/);
  // REQ-1059 (Dec 22): the site's calls get their own pool (carmacars-rest-web), so clients of the public API cannot hold its
  // connections (the 08:06 UTC load test cost 15 page renders); supabase-rest when it is not ready
  assert.match(sh, /dcw up -d rest-web[^\n]*pg_ready carmacars-rest-web; then own='http:\/\/carmacars-rest-web:3000'/);
  assert.match(sh, /printf "DB_REST_URL='%s'\\n" "\$1"/);
  const compose = readFileSync(new URL('../../../../infra/vps/web/docker-compose.yml', import.meta.url), 'utf8');
  assert.match(compose, /rest-web:\n\s+container_name: carmacars-rest-web\n\s+image: postgrest\/postgrest:v14\.18/);
  // REQ-1059 (Dec 23): the settings defaults go before the first migration (each one makes the API reload), then the API's sessions, never the one that listens
  const db = readFileSync(new URL('../../../../scripts/deploy/supabase.sh', import.meta.url), 'utf8');
  assert.match(db, /\[ "\$count" = 0 \] && settings_defaults\n\s+log "applying \$name"/);
  assert.match(db, /\[ "\$count" -gt 0 \] && fresh_api_sessions\n/);
  assert.match(db, /usename = 'authenticator' and state = 'idle'[^\n]*query !~\* '\^\\s\*listen'/);
  // REQ-1059 (Dec 25): a migration gives up on a busy table long before the 5 s a visitor's page may take: the pages queue behind its wait
  const wait = /set local lock_timeout = '(\d+)s'/.exec(db);
  assert.ok(wait && Number(wait[1]) <= 2, 'the deploy waits at most 2 s for a table lock');
  // only a JWT bearer goes direct (PostgREST checks it itself, no Kong); a server not reached goes to the public API in the same try
  const sb = readFileSync(new URL('./supabase.ts', import.meta.url), 'utf8');
  assert.match(sb, /bearer\?\.startsWith\('eyJ'\) \? directRest/);
  assert.match(sb, /if \(!neverReached\(e\) \|\| signal\?\.aborted\) throw e;[^\n]*\n\s*\}\n\s*return postgrestRpc\(fetch, t,/);
});

test('REQ-1059: a call that gave up says where its time went', () => {
  assert.equal(gaveUpWhere(0, 0, 6_010, 6_000), ' (no turn in time)');
  assert.equal(gaveUpWhere(0, 200, 6_010, 6_000), ' (no answer in time)');
  assert.equal(gaveUpWhere(0, 200, 9_000, 6_000), ' (the website was stalled)');
});

// REQ-561 (Jan 2 2027): from outside, Caddy lets through the functions a browser calls and nothing else of the database API
test('REQ-561: the Caddyfile lets every function a browser calls through, and no page read', async () => {
  const { readFileSync, globSync } = await import('node:fs');
  const at = (p: string) => new URL(p, import.meta.url);
  const rule = /@rest_other \{\n([\s\S]*?)\n\t\}/.exec(readFileSync(at('../../../../infra/vps/supabase/caddy/Caddyfile'), 'utf8'))![1]!;
  assert.match(rule, /^\t\tpath \/rest\/\*$/m);
  assert.match(rule, /^\t\tnot remote_ip private_ranges$/m, 'the website\'s own calls are never refused');
  const open = [...rule.matchAll(/\/rest\/v1\/rpc\/(\S+)/g)].map((m) => m[1]!);
  const list = /BROWSER_FUNCTIONS = new Set<FnName>\(\[([\s\S]*?)\]\)/.exec(readFileSync(at('./repo.ts'), 'utf8'))![1]!.replace(/\/\/.*$/gm, '');
  const browser = new Set([...list.matchAll(/'(\w+)'/g)].map((m) => m[1]!));
  assert.deepEqual([...open].sort(), [...browser, 'site_settings_public', 'server_*', 'photo_render_backfill'].sort());
  const src = at('../../').pathname;
  const called = globSync('**/*.{ts,tsx}', { cwd: src }).flatMap((f) => [...readFileSync(src + f, 'utf8').matchAll(/\b(?:browserRpc|publicRead)\b[^'\n]*\('(\w+)'/g)].map((m) => m[1]!));
  assert.ok(called.length > 15, 'the calls are found');
  const direct = globSync('**/*.{ts,tsx}', { cwd: src }).filter((f) => !/\.test\.tsx?$/.test(f) && readFileSync(src + f, 'utf8').includes('supabaseBrowser'));
  assert.deepEqual(direct.sort(), ['lib/browser-rpc.ts', 'lib/supabase/browser.ts'], 'a browser reads the database through browserRpc only');
  for (const fn of called) assert.ok(open.includes(fn), `${fn} is called by browsers but refused by infra/vps/supabase/caddy/Caddyfile @rest_other`);
});
