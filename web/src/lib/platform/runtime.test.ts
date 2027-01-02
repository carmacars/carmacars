import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cloudflareEnv, deploymentId, emailBinding, hostingTarget, internalUrl, selfFetcher, storageProviderFor } from './runtime.ts';
import { cronEnabled, jobsForTick, tickStarts, TICK_STEP_MS } from './cron-plan.ts';
import { askApp } from './app-link.ts';
import { readdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import type { JobsDue } from '../edge/cron-gate.ts';

const NODE = { HOSTING_TARGET: 'node' };
const worker = (bindings: Record<string, unknown>) => async () => bindings;
const noWorker = async (): Promise<never> => { throw new Error('not in a Worker'); };
const neverLoaded = async (): Promise<never> => { assert.fail('the Cloudflare context must not be asked for on Node'); };

test('the hosting target is Cloudflare unless HOSTING_TARGET=node', () => {
  assert.equal(hostingTarget({}), 'cloudflare');
  assert.equal(hostingTarget({ HOSTING_TARGET: 'cloudflare' }), 'cloudflare');
  assert.equal(hostingTarget({ HOSTING_TARGET: 'vercel' }), 'cloudflare');
  assert.equal(hostingTarget({ HOSTING_TARGET: ' Node ' }), 'node');
});

test('cloudflareEnv: the bindings in a Worker, null outside one, never asked for on Node', async () => {
  const env = { AI: { run: async () => 1 } };
  assert.equal(await cloudflareEnv({}, worker(env)), env);
  assert.equal(await cloudflareEnv({}, noWorker), null);
  assert.equal(await cloudflareEnv(NODE, neverLoaded), null);
});

test('internalUrl: the same path on the app\'s own port when INTERNAL_ORIGIN is set', () => {
  assert.equal(internalUrl('https://carmacars.example/api/jobs/pdf?x=1', { INTERNAL_ORIGIN: 'http://127.0.0.1:3100' }), 'http://127.0.0.1:3100/api/jobs/pdf?x=1');
  assert.equal(internalUrl('https://carmacars.example/api/jobs/pdf', {}), 'https://carmacars.example/api/jobs/pdf');
  assert.equal(internalUrl('https://carmacars.example/a', { INTERNAL_ORIGIN: 'not an address' }), 'https://carmacars.example/a');
});

test('selfFetcher: the service binding in the Worker, a plain request elsewhere (to the inner port on Node)', async () => {
  const seen: string[] = [];
  const binding = { fetch: async (r: Request) => { seen.push(`binding ${r.url}`); return new Response('ok'); } };
  const f = (async (r: string | URL | Request) => { seen.push(`fetch ${(r as Request).method} ${(r as Request).url} ${(r as Request).headers.get('authorization')}`); return new Response('ok'); }) as typeof fetch;
  const req = () => new Request('https://carmacars.example/api/jobs/pdf', { method: 'POST', headers: { authorization: 'Bearer x' }, body: '{}' });
  await (await selfFetcher({}, worker({ WORKER_SELF_REFERENCE: binding }), f)).fetch(req());
  await (await selfFetcher({}, noWorker, f)).fetch(req());
  await (await selfFetcher({ ...NODE, INTERNAL_ORIGIN: 'http://127.0.0.1:3100' }, neverLoaded, f)).fetch(req());
  assert.deepEqual(seen, [
    'binding https://carmacars.example/api/jobs/pdf',
    'fetch POST https://carmacars.example/api/jobs/pdf Bearer x',
    'fetch POST http://127.0.0.1:3100/api/jobs/pdf Bearer x'
  ]);
});

test('emailBinding and deploymentId: the Worker\'s, and on Node no binding and the image\'s commit', async () => {
  const EMAIL = { send: async () => ({ messageId: 'm' }) };
  assert.equal(await emailBinding({}, worker({ EMAIL })), EMAIL);
  assert.equal(await emailBinding({}, worker({ EMAIL: {} })), null);
  assert.equal(await emailBinding(NODE, neverLoaded), null);
  assert.equal(await deploymentId({}, worker({ CF_VERSION_METADATA: { id: 'v-123' } })), 'v-123');
  assert.equal(await deploymentId({ DEPLOY_VERSION: 'abc' }, noWorker), null);
  assert.equal(await deploymentId({ ...NODE, DEPLOY_VERSION: 'abc1234' }, neverLoaded), 'abc1234');
  assert.equal(await deploymentId(NODE, neverLoaded), null);
});

test('storageProviderFor: R2 bindings only in a Worker; on Node the S3 keys or a plain refusal', () => {
  assert.equal(storageProviderFor('r2-binding', {}), 'r2-binding');
  assert.equal(storageProviderFor('supabase', NODE), 'supabase');
  assert.equal(storageProviderFor('local', NODE), 'local');
  assert.equal(storageProviderFor('r2-binding', { ...NODE, R2_ACCOUNT_ID: 'a', R2_ACCESS_KEY_ID: 'k', R2_SECRET_ACCESS_KEY: 's' }), 'r2');
  assert.throws(() => storageProviderFor('r2-binding', NODE), /STORAGE_PROVIDER=supabase/);
});

const DUE: JobsDue = { listing: true, seo: false, pdf: true, phone: true, turo: false, agreements: true, reviews: false, crm: false, deposits: true, ads: false, checked: true };

test('jobsForTick: nothing between the five-minute ticks; the due jobs, the hourly ones on their tick', () => {
  assert.deepEqual(jobsForTick({ full: false, minute: 3 }, DUE, true), []);
  assert.deepEqual(jobsForTick({ full: true, minute: 0 }, DUE, true).map((j) => j.path), [
    '/api/jobs/listing', '/api/jobs/phone', '/api/jobs/push', '/api/jobs/public-rebuild', '/api/jobs/statements', '/api/jobs/wallet', '/api/jobs/pdf', '/api/jobs/agreements', '/api/jobs/deposits', '/api/jobs/cover', '/api/jobs/licence-province'
  ]);
  assert.deepEqual(jobsForTick({ full: true, minute: 5 }, DUE, false).map((j) => j.path), [
    '/api/jobs/listing', '/api/jobs/phone', '/api/jobs/public-rebuild', '/api/jobs/pdf', '/api/jobs/agreements', '/api/jobs/deposits', '/api/jobs/cover', '/api/jobs/licence-province', '/api/jobs/purge'
  ]);
  assert.ok(jobsForTick({ full: true, minute: 10 }, DUE, false).some((j) => j.path === '/api/jobs/usage'));
  assert.ok(!jobsForTick({ full: true, minute: 20 }, DUE, false).some((j) => /statements|purge|usage/.test(j.path)));
  assert.deepEqual(jobsForTick({ full: true, minute: 20 }, DUE, false).find((j) => j.path === '/api/jobs/public-rebuild'), { path: '/api/jobs/public-rebuild', body: '{"check":true}' });
});

test('jobsForTick: every job the Worker\'s cron runs when all are due', () => {
  const all: JobsDue = { ...DUE, seo: true, turo: true, reviews: true, crm: true, ads: true, meet: true, gsc: true, interviews: true, car_values: true, wallet: true, money: true, bills: true, notices: true, etransfers: true, outreach: true };
  const paths = jobsForTick({ full: true, minute: 0 }, all, true).map((j) => j.path.replace('/api/jobs/', ''));
  assert.deepEqual(paths, ['listing', 'seo', 'phone', 'etransfers', 'outreach', 'interviews', 'push', 'reviews', 'meet', 'gsc', 'ads', 'car-values', 'public-rebuild', 'statements', 'wallet', 'pdf', 'turo-rematch', 'agreements', 'partner-crm', 'deposits', 'money-auto', 'bills', 'notices', 'cover', 'licence-province']);
});

test('cronEnabled: only when asked for, so the jobs never run twice while the Worker\'s cron still does', () => {
  assert.equal(cronEnabled({}), false);
  assert.equal(cronEnabled({ CRON_ENABLED: '0' }), false);
  assert.equal(cronEnabled({ CRON_ENABLED: '1' }), true);
  assert.equal(cronEnabled({ CRON_ENABLED: ' On ' }), true);
});

test('REQ-1059: the jobs of a tick start one after another, never all at once (busy errors after the tick, Dec 20)', () => {
  const jobs = jobsForTick({ full: true, minute: 0 }, DUE, true);
  const starts = tickStarts(jobs);
  assert.equal(starts.length, jobs.length);
  starts.forEach((j, i) => { assert.equal(j.at, i * TICK_STEP_MS); assert.equal(j.path, jobs[i]?.path); });
  assert.ok(TICK_STEP_MS >= 2_000);
  // every job still starts well inside the five minutes before the next tick
  assert.ok((starts.at(-1)?.at ?? 0) < 120_000);
  const server = readFileSync(new URL('../../../scripts/vps-server.mjs', import.meta.url), 'utf8');
  assert.match(server, /tickStarts\(jobsForTick\(/);
  assert.doesNotMatch(server, /for \(const j of jobsForTick\([^)]*\)\) void runJob/);
});

test('askApp (REQ-1059, REQ-785): a page read whose link to the app breaks is asked once more; a write is never sent twice', async () => {
  let breaks = 1;
  const seen: string[] = [];
  const app = http.createServer((q, r) => { seen.push(q.method!); if (breaks-- > 0) q.socket.destroy(); else r.end('page'); });
  await new Promise<void>((ok) => app.listen(0, '127.0.0.1', ok));
  const ask = (method: string, broken: number) => new Promise<number>((ok) => {
    breaks = broken; seen.length = 0;
    askApp({ port: (app.address() as AddressInfo).port, method, path: '/', headers: {}, body: Readable.from([]), log: () => undefined },
      (r) => { r.resume(); ok(r.statusCode!); }, () => ok(502));
  });
  assert.equal(await ask('GET', 1), 200);
  assert.deepEqual(seen, ['GET', 'GET']);
  assert.equal(await ask('GET', 5), 502);
  assert.equal(seen.length, 2);
  assert.equal(await ask('POST', 1), 502);
  assert.deepEqual(seen, ['POST']);
  app.close();
});

// REQ-1446: a job route the server never ticks is work that silently never happens (the money check, Dec 26).
test('every job route is run by the server tick, or says here who runs it', () => {
  const elsewhere: Record<string, string> = {
    'academy-video': 'the academy videos workflow', 'guide-content': 'the guides PDF workflow', 'guide-pdf': 'the guides PDF workflow', 'guide-rewrite': 'the guides workflow',
    'guide-upkeep': 'the guides workflow', 'guide-upkeep-run': 'the guides workflow', 'drive-import': 'the app, when an import starts', translate: 'the SEO translation workflow',
    'warm-up': 'the deploy and catalog workflows',
    'owner-debit': 'NOT SCHEDULED: it takes money from owners, so it waits for the owner to say (REQ-792)',
  };
  const plan = readFileSync(new URL('./cron-plan.ts', import.meta.url), 'utf8');
  const missing = readdirSync(new URL('../../app/api/jobs/', import.meta.url)).filter((j) => !plan.includes(`'/api/jobs/${j}'`) && !elsewhere[j]);
  assert.deepEqual(missing, []);
});
