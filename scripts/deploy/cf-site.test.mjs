// r48 (3070): scripts/deploy/cf-site.sh against a small stand-in of Cloudflare's API (no network, no token): the cutover's
// steps A and B, their rollback, idempotency, the Origin CA certificate, and a token without some permissions.
//   node --test scripts/deploy/cf-site.test.mjs        (needs bash, curl, jq, openssl; run by deploy-vps node-smoke)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, 'cf-site.sh');
const IP = '54.39.111.152';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-site-'));

// a stand-in for Cloudflare's Origin CA: signs the CSR for the hostnames asked, issuer "CloudFlare Origin SSL ECC ..."
execFileSync('openssl', ['ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', `${tmp}/ca.key`]);
execFileSync('openssl', ['req', '-x509', '-new', '-key', `${tmp}/ca.key`, '-days', '30', '-subj', '/O=CloudFlare, Inc./OU=CloudFlare Origin SSL ECC Certificate Authority/CN=test', '-out', `${tmp}/ca.pem`]);
function sign(csr, hostnames, days) {
  fs.writeFileSync(`${tmp}/req.csr`, csr);
  fs.writeFileSync(`${tmp}/ext.cnf`, `subjectAltName=${hostnames.map((h) => `DNS:${h}`).join(',')}\n`);
  execFileSync('openssl', ['x509', '-req', '-in', `${tmp}/req.csr`, '-CA', `${tmp}/ca.pem`, '-CAkey', `${tmp}/ca.key`, '-CAcreateserial', '-days', String(days), '-extfile', `${tmp}/ext.cnf`, '-out', `${tmp}/leaf.pem`], { stdio: 'ignore' });
  return fs.readFileSync(`${tmp}/leaf.pem`, 'utf8');
}

function world() {
  return {
    deny: new Set(), // "METHOD /path-prefix" refused with 9109
    records: [
      { id: 'r1', type: 'MX', name: 'carmacars.ca', content: 'mx.example', proxied: false },
      { id: 'r2', type: 'A', name: 'new.carmacars.ca', content: '192.0.2.9', proxied: false }
    ],
    settings: { ssl: 'full', always_use_https: 'on', ssl_automatic_mode: 'auto' },
    location: false,
    domains: [
      { id: 'd1', hostname: 'carmacars.ca', service: 'carmacars-prod' },
      { id: 'd2', hostname: 'www.carmacars.ca', service: 'carmacars-prod' },
      { id: 'd3', hostname: 'shop.carmacars.ca', service: 'other-worker' }
    ],
    routes: [{ id: 'w1', pattern: 'www.carmacars.ca/*', script: 'carmacars-prod' }, { id: 'w2', pattern: 'blog.carmacars.ca/*', script: 'carmacars-prod' }],
    crons: [{ cron: '* * * * *' }],
    certs: 0,
    certDays: 5475,
    n: 10
  };
}
let W = world();

const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const u = new URL(req.url, 'http://x');
    const p = u.pathname.replace(/^\/client\/v4/, '');
    const ok = (result) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ success: true, errors: [], result })); };
    const no = (code, msg, status = 400) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify({ success: false, errors: [{ code, message: msg }] })); };
    for (const d of W.deny) { const [m, pre] = d.split(' '); if (req.method === m && p.startsWith(pre)) return no(9109, 'Unauthorized to access requested resource', 403); }
    const json = body ? JSON.parse(body) : null;
    let m;
    if (p === '/zones' && req.method === 'GET') return ok(u.searchParams.get('name') === 'carmacars.ca' ? [{ id: 'z1', name: 'carmacars.ca' }] : []);
    if (p === '/zones/z1/dns_records' && req.method === 'GET') {
      let r = W.records;
      if (u.searchParams.get('name')) r = r.filter((x) => x.name === u.searchParams.get('name'));
      if (u.searchParams.get('type')) r = r.filter((x) => x.type === u.searchParams.get('type'));
      if (u.searchParams.get('proxied')) r = r.filter((x) => x.proxied);
      return ok(r);
    }
    if (p === '/zones/z1/dns_records' && req.method === 'POST') {
      if (W.domains.some((d) => d.hostname === json.name)) return no(81053, 'An A, AAAA, or CNAME record with that host already exists');
      const rec = { id: `r${++W.n}`, ...json }; W.records.push(rec); return ok(rec);
    }
    if ((m = /^\/zones\/z1\/dns_records\/(\w+)$/.exec(p))) {
      const i = W.records.findIndex((x) => x.id === m[1]);
      if (i < 0) return no(81044, 'Record does not exist', 404);
      if (req.method === 'DELETE') { W.records.splice(i, 1); return ok({ id: m[1] }); }
      if (req.method === 'PATCH') { Object.assign(W.records[i], json); return ok(W.records[i]); }
    }
    if ((m = /^\/zones\/z1\/settings\/(\w+)$/.exec(p))) {
      if (req.method === 'GET') return ok({ id: m[1], value: W.settings[m[1]] });
      W.settings[m[1]] = json.value; return ok({ id: m[1], value: json.value });
    }
    if (p === '/zones/z1/managed_headers') {
      if (req.method === 'GET') return ok({ managed_request_headers: [{ id: 'add_visitor_location_headers', enabled: W.location }], managed_response_headers: [] });
      W.location = json.managed_request_headers.find((x) => x.id === 'add_visitor_location_headers')?.enabled ?? W.location; return ok({});
    }
    if (p === '/accounts/acc/workers/domains' && req.method === 'GET') return ok(W.domains);
    if (p === '/accounts/acc/workers/domains' && req.method === 'PUT') {
      if (W.records.some((r) => r.name === json.hostname && ['A', 'AAAA', 'CNAME'].includes(r.type))) return no(100117, 'Hostname already has externally managed DNS records');
      const d = { id: `d${++W.n}`, hostname: json.hostname, service: json.service }; W.domains.push(d); return ok(d);
    }
    if ((m = /^\/accounts\/acc\/workers\/domains\/(\w+)$/.exec(p)) && req.method === 'DELETE') { W.domains = W.domains.filter((d) => d.id !== m[1]); return ok(null); }
    if (p === '/zones/z1/workers/routes' && req.method === 'GET') return ok(W.routes);
    if ((m = /^\/zones\/z1\/workers\/routes\/(\w+)$/.exec(p)) && req.method === 'DELETE') { W.routes = W.routes.filter((r) => r.id !== m[1]); return ok({ id: m[1] }); }
    if (p === '/accounts/acc/workers/scripts/carmacars-prod/schedules') {
      if (req.method === 'GET') return ok({ schedules: W.crons });
      W.crons = json; return ok({ schedules: json });
    }
    if (p === '/certificates' && req.method === 'POST') { W.certs++; return ok({ id: 'c1', certificate: sign(json.csr, json.hostnames, W.certDays) }); }
    return no(7003, `no route ${req.method} ${p}`, 404);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const API = `http://127.0.0.1:${server.address().port}/client/v4`;
test.after(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

// async: the stand-in API runs in this process, so the script must not block the event loop (spawnSync would)
function run(args, extra = {}) {
  const env = { PATH: process.env.PATH, HOME: process.env.HOME ?? tmp, CF_API: API, CLOUDFLARE_API_TOKEN: 't', CLOUDFLARE_ACCOUNT_ID: 'acc', DOMAIN: 'carmacars.ca', DEPLOY_HOST: IP, ...extra };
  return new Promise((resolve) => {
    const c = spawn('bash', [SCRIPT, ...args], { env });
    let out = '', err = '';
    c.stdout.on('data', (d) => { out += d; });
    c.stderr.on('data', (d) => { err += d; });
    c.on('close', (code) => resolve({ code, out: out.trim(), err }));
  });
}
const site = (n) => W.records.filter((r) => r.name === n && ['A', 'AAAA', 'CNAME'].includes(r.type));

test('A: the new record, location headers and SSL Full (strict), twice with the same result', async () => {
  W = world();
  for (let i = 0; i < 2; i++) {
    const r = await run(['prepare']);
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(site('new.carmacars.ca').map((x) => [x.type, x.content, x.proxied]), [['A', IP, true]]);
    assert.equal(W.location, true);
    assert.equal(W.settings.ssl, 'strict');
    assert.equal(W.settings.always_use_https, 'on', 'Always Use HTTPS is left alone (the Origin CA certificate needs nothing from it)');
    assert.equal(W.records.filter((x) => x.type === 'MX').length, 1);
  }
});

test('the Origin CA certificate: made once, then reused while it covers the domain', async () => {
  W = world();
  const dir = path.join(tmp, 'o1');
  const a = await run(['origin-cert', dir]);
  assert.equal(a.out, 'new', a.err);
  assert.equal(W.certs, 1);
  const pub = (args) => execFileSync('openssl', args, { encoding: 'utf8' });
  assert.equal(pub(['x509', '-in', `${dir}/cert.pem`, '-noout', '-pubkey']), pub(['pkey', '-in', `${dir}/key.pem`, '-pubout']), 'the key matches the certificate');
  assert.equal((fs.statSync(`${dir}/key.pem`).mode & 0o777).toString(8), '600');
  // r50 infra: the exact web hostnames, never *.DOMAIN (a wildcard in Caddy also takes api. and meet., which are DNS-only)
  assert.match(pub(['x509', '-in', `${dir}/cert.pem`, '-noout', '-ext', 'subjectAltName']), /DNS:carmacars\.ca, DNS:www\.carmacars\.ca/);
  assert.doesNotMatch(pub(['x509', '-in', `${dir}/cert.pem`, '-noout', '-ext', 'subjectAltName']), /\*/);
  const b = await run(['origin-cert', path.join(tmp, 'o2'), `${dir}/cert.pem`]);
  assert.equal(b.out, 'reuse', b.err);
  assert.equal(W.certs, 1);
  // a certificate about to end is replaced
  W.certDays = 10;
  await run(['origin-cert', path.join(tmp, 'o3')]);
  W.certDays = 5475;
  assert.equal((await run(['origin-cert', path.join(tmp, 'o4'), path.join(tmp, 'o3', 'cert.pem')])).out, 'new');
  // a wildcard certificate (made before r50 infra) is replaced; the hostnames asked are the ones made
  fs.mkdirSync(path.join(tmp, 'ow'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'ow', 'cert.pem'), sign(execFileSync('openssl', ['req', '-new', '-key', `${dir}/key.pem`, '-subj', '/CN=carmacars.ca'], { encoding: 'utf8' }), ['carmacars.ca', '*.carmacars.ca'], 5475));
  const hosts = { ORIGIN_HOSTS: 'new.carmacars.ca,carmacars.ca,www.carmacars.ca' };
  const w = await run(['origin-cert', path.join(tmp, 'o6'), path.join(tmp, 'ow', 'cert.pem')], hosts);
  assert.equal(w.out, 'new', w.err);
  assert.equal((await run(['origin-cert', path.join(tmp, 'o7'), path.join(tmp, 'o6', 'cert.pem')], hosts)).out, 'reuse');
  assert.equal((await run(['origin-cert', path.join(tmp, 'o8'), path.join(tmp, 'o6', 'cert.pem')], { ORIGIN_HOSTS: 'carmacars.ca,shop.carmacars.ca' })).out, 'new', 'a hostname not covered: a new one');
});

test('a token without SSL and Certificates permission: none, the permission named, the run goes on', async () => {
  W = world();
  W.deny.add('POST /certificates');
  const r = await run(['origin-cert', path.join(tmp, 'o5')]);
  assert.equal(r.code, 0);
  assert.equal(r.out, 'none');
  assert.match(r.err, /Zone > SSL and Certificates > Edit/);
  assert.ok(!fs.existsSync(path.join(tmp, 'o5', 'key.pem')), 'no stray key is left');
});

test('B: the Worker loses its cron and its domains, the apex and www point at the server; again changes nothing; the rollback restores it', async () => {
  W = world();
  const envf = path.join(tmp, 'genv');
  fs.writeFileSync(envf, '');
  for (let i = 0; i < 2; i++) {
    const r = await run(['switch'], { GITHUB_ENV: envf });
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(W.crons, []);
    assert.deepEqual(W.domains.map((d) => d.hostname), ['shop.carmacars.ca'], 'another Worker keeps its domain');
    assert.deepEqual(W.routes.map((r) => r.pattern), ['blog.carmacars.ca/*'], 'other routes stay');
    for (const h of ['carmacars.ca', 'www.carmacars.ca']) assert.deepEqual(site(h).map((x) => [x.type, x.content, x.proxied]), [['A', IP, true]]);
  }
  assert.match(fs.readFileSync(envf, 'utf8'), /CF_WORKER_CRON=off/);
  assert.equal((await run(['live-on'])).out, 'vps');
  const back = await run(['unswitch']);
  assert.equal(back.code, 0, back.err);
  assert.deepEqual(site('carmacars.ca'), []);
  assert.deepEqual(W.domains.map((d) => d.hostname).sort(), ['carmacars.ca', 'shop.carmacars.ca', 'www.carmacars.ca']);
  assert.deepEqual(W.crons, [{ cron: '* * * * *' }]);
  assert.equal((await run(['live-on'])).out, 'worker');
});

test('B without Workers permission: the cron stays, CF_WORKER_CRON=on (the server keeps its cron off), the permission named', async () => {
  W = world();
  W.deny.add('PUT /accounts/acc/workers/scripts');
  W.deny.add('DELETE /accounts/acc/workers/domains');
  const envf = path.join(tmp, 'genv2');
  fs.writeFileSync(envf, '');
  const r = await run(['switch'], { GITHUB_ENV: envf });
  assert.equal(r.code, 0);
  assert.match(fs.readFileSync(envf, 'utf8'), /CF_WORKER_CRON=on/);
  assert.match(r.err, /Account > Workers Scripts > Edit/);
  assert.deepEqual(W.crons, [{ cron: '* * * * *' }]);
});

test('proxy: the Let\'s Encrypt window makes only the server\'s A record DNS-only, then proxied again; other names untouched', async () => {
  W = world();
  assert.equal((await run(['prepare'])).code, 0);
  const off = await run(['proxy', 'new.carmacars.ca', 'off']);
  assert.equal(off.code, 0, off.err);
  assert.equal(off.out, '1');
  assert.deepEqual(site('new.carmacars.ca').map((x) => [x.content, x.proxied]), [[IP, false]]);
  assert.equal((await run(['proxy', 'new.carmacars.ca', 'off'])).out, '1', 'again changes nothing');
  assert.equal((await run(['proxy', 'carmacars.ca', 'off'])).out, '0', 'a name still on the Worker has no record to the server');
  const on = await run(['proxy', 'new.carmacars.ca', 'on']);
  assert.equal(on.code, 0, on.err);
  assert.deepEqual(site('new.carmacars.ca').map((x) => [x.content, x.proxied]), [[IP, true]]);
  assert.equal(W.records.filter((x) => x.type === 'MX').length, 1);
});

test('live-on: the input wins, then the variable; an unreadable zone fails', async () => {
  W = world();
  assert.equal((await run(['live-on'], { WEB_LIVE_ON_INPUT: 'vps' })).out, 'vps');
  assert.equal((await run(['live-on'], { WEB_LIVE_ON_VAR: 'vps' })).out, 'vps');
  assert.equal((await run(['live-on'])).out, 'worker');
  W.deny.add('GET /zones');
  assert.notEqual((await run(['live-on'])).code, 0);
});

// r50 hotfix2: a reload with unchanged config text is skipped by Caddy, which kept serving the old wildcard Origin CA
// certificate for api. and meet. (deploy-vps 45956912204). Every reload of the deploy forces, and the deploy restarts
// Caddy when it hands out a certificate other than the file's, then requires a trusted certificate for the API.
test('the deploy forces Caddy onto the certificate on disk and checks the API certificate', () => {
  const remote = fs.readFileSync(path.join(HERE, 'web-vps-remote.sh'), 'utf8');
  const reloads = remote.match(/caddy reload [^\n;|]*/g) ?? [];
  assert.ok(reloads.length >= 3);
  for (const r of reloads) assert.match(r, /--force/, r);
  assert.match(remote, /caddy_site\n[\s\S]*livekit_up[^\n]*\n\s*caddy_cert_sync\n/);
  assert.match(remote, /docker restart supabase-caddy/);
  const web = fs.readFileSync(path.join(HERE, 'web-vps.sh'), 'utf8');
  assert.match(web, /has_cert "\$api" \|\| \{ tls_diag "\$api"; die/);
});

// REQ-1359: a changed Caddyfile reaches the server, and goes back by itself when the site's own sign-in call stops answering.
test('caddyfile_sync: puts the new file in, goes back when sign-in stops answering, does nothing when it is the same', () => {
  const remote = fs.readFileSync(path.join(HERE, 'web-vps-remote.sh'), 'utf8');
  const fn = remote.slice(remote.indexOf('sign_in_answers() {'), remote.indexOf('\n}\n', remote.indexOf('caddyfile_sync() {')) + 3).replaceAll('/opt/carmacars/state', '$S/state');
  assert.match(remote, /start "\$TAG"[\s\S]*caddyfile_sync \|\| true\n/);
  // REQ-1359: Caddy listens on IPv4 only, where it sees the caller's own address
  const ports = /container_name: supabase-caddy[\s\S]*?ports:\n((?: {6}- .*\n)+)/.exec(fs.readFileSync(path.join(HERE, '../../infra/vps/supabase/docker-compose.yml'), 'utf8'))?.[1].trim().split('\n') ?? [];
  assert.ok(ports.length === 3 && ports.every((x) => x.trim().startsWith('- 0.0.0.0:')), 'Caddy is published on IPv4 only');
  const run = ({ now = 'OLD', valid = true, answers = () => 'true', reload = true, keeps = true }) => {
    const S = fs.mkdtempSync(path.join(os.tmpdir(), 'cfs-'));
    for (const d of ['caddy', 'state', 't']) fs.mkdirSync(path.join(S, d));
    fs.writeFileSync(path.join(S, 'caddy/Caddyfile'), now); fs.writeFileSync(path.join(S, 't/Caddyfile'), 'NEW');
    const sh = `set -u
S='${S}'; T="$S/t"
say() { echo "say: $*"; }
sleep() { :; }
${keeps ? '' : 'cp() { return 1; }'}
docker() { case "$*" in
  *' cat '*) cat "$S/caddy/Caddyfile" ;;
  *' node '*) f=$(cat "$S/caddy/Caddyfile"); if [ "$f" = NEW ]; then ${answers('NEW')}; else ${answers('OLD')}; fi ;;
  *validate*) ${valid} ;;
  *reload*) echo reload >> "$S/log"; [ "$(cat "$S/caddy/Caddyfile")" != NEW ] || ${reload} ;;
  esac; }
${fn}
caddyfile_sync; echo "rc=$?"`;
    const out = execFileSync('bash', ['-c', sh], { encoding: 'utf8' });
    return { out, file: fs.readFileSync(path.join(S, 'caddy/Caddyfile'), 'utf8'), kept: fs.readdirSync(path.join(S, 'state')).length, reloads: fs.existsSync(path.join(S, 'log')) ? fs.readFileSync(path.join(S, 'log'), 'utf8').split('\n').length - 1 : 0 };
  };
  const good = run({});
  assert.match(good.out, /rc=0/); assert.equal(good.file, 'NEW'); assert.equal(good.kept, 1); assert.equal(good.reloads, 1);
  assert.deepEqual({ ...run({ now: 'NEW' }), out: '' }, { out: '', file: 'NEW', kept: 0, reloads: 0 }, 'the same file: nothing happens');
  const locked = run({ answers: (f) => (f === 'NEW' ? 'false' : 'true') });
  assert.match(locked.out, /the one before is back and answers\nrc=1/); assert.equal(locked.file, 'OLD'); assert.equal(locked.reloads, 2);
  const refused = run({ reload: false });
  assert.match(refused.out, /rc=1/); assert.equal(refused.file, 'OLD', 'Caddy refused it');
  for (const r of [run({ keeps: false }), run({ valid: false }), run({ answers: () => 'false' })]) { assert.match(r.out, /rc=1/); assert.equal(r.file, 'OLD'); assert.equal(r.reloads, 0); }
});

// r50 hotfix2 review: caddy_cert_sync restarts Caddy only when a served certificate differs from the expected one, never
// for a host that answers nothing, skips the API wait without API_HOSTNAME, and a failed restart only warns.
test('caddy_cert_sync: restart only on a real difference; no API, no wait; a failed restart warns', () => {
  const remote = fs.readFileSync(path.join(HERE, 'web-vps-remote.sh'), 'utf8');
  const fn = remote.slice(remote.indexOf('caddy_cert_sync() {'), remote.indexOf('\n}\n', remote.indexOf('caddy_cert_sync() {')) + 3);
  const run = ({ web, api = 'api.example.test', apiIssuer = 'R3 Encrypt', dockerFails = false }) => {
    const S = fs.mkdtempSync(path.join(os.tmpdir(), 'ccs-'));
    fs.mkdirSync(path.join(S, 'caddy/sites/origin'), { recursive: true });
    fs.writeFileSync(path.join(S, 'caddy/sites/origin/cert.pem'), 'PEM');
    fs.writeFileSync(path.join(S, 'caddy/sites/web.caddy'), 'new.example.test {\n  tls /etc/caddy/sites/origin/cert.pem key.pem\n}\n');
    fs.writeFileSync(path.join(S, 'defaults.env'), `API_HOSTNAME=${api}\n`);
    const sh = `set -u
S='${S}'
say() { echo "say: $*"; }
sleep() { :; }
openssl() { echo 'sha256 Fingerprint=FILE'; }
served() { case "$1:$2" in new.example.test:-fingerprint) echo '${web}' ;; api.example.test:-issuer) echo 'issuer=O = ${apiIssuer}' ;; esac; }
docker() { echo "docker: $*" >> "$S/docker.log"; ${dockerFails ? 'return 1' : 'return 0'}; }
${fn}
caddy_cert_sync; echo "rc=$?"; cat "$S/docker.log" 2>/dev/null || true`;
    return execFileSync('bash', ['-c', sh], { encoding: 'utf8' });
  };
  assert.doesNotMatch(run({ web: 'sha256 Fingerprint=FILE' }), /docker: restart/, 'the same certificate: no restart');
  assert.doesNotMatch(run({ web: '' }), /docker: restart/, 'a host that answers nothing: no restart');
  assert.match(run({ web: 'sha256 Fingerprint=OLD' }), /docker: restart supabase-caddy/, 'another certificate: restart');
  const noApi = run({ web: 'sha256 Fingerprint=OLD', api: '' });
  assert.match(noApi, /docker: restart/); assert.doesNotMatch(noApi, /now serves/, 'no API_HOSTNAME: no wait'); assert.match(noApi, /rc=0/);
  const failed = run({ web: 'sha256 Fingerprint=OLD', dockerFails: true });
  assert.match(failed, /WARNING: Caddy could not be restarted/); assert.match(failed, /rc=0/);
  assert.match(run({ web: 'sha256 Fingerprint=FILE', apiIssuer: 'CloudFlare Origin' }), /docker: restart/, 'the API on an Origin CA certificate: restart');
});
