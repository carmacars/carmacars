// The deploy and backup shell rules (0320, 0321): which logical backups are kept (scripts/backup/keep.sh) and the owner-step
// annotation of every deploy (scripts/deploy/owner-steps.sh, offline: no database).
//   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';

const ROOT = join(import.meta.dirname, '../../..');
const run = (script: string, args: string[], env: Record<string, string> = {}) =>
  execFileSync('bash', [join(ROOT, script), ...args], { encoding: 'utf8', env: { ...process.env, CF_EMAIL_BINDING: '', OWNER_STEPS_JSON: '', FEE_AUDIT_JSON: '', OUTBOX_STALE_JSON: '', GITHUB_STEP_SUMMARY: '', ...env } });

test('logical backups: the last 7 nights and the Sundays of the last 4 weeks', () => {
  const out = run('scripts/backup/keep.sh', ['--now', '2026-11-01T07:30Z', '--days', '7', '--weeks', '4',
    '2026-10-31T0723Z', '2026-10-26T0723Z', '2026-10-25T0723Z', '2026-10-24T0723Z', '2026-10-18T0723Z', '2026-10-11T0723Z', '2026-10-04T0723Z', '2026-09-27T0723Z', 'not-a-stamp']);
  assert.equal(out.trim(), ['keep 2026-10-31T0723Z', 'keep 2026-10-26T0723Z', 'keep 2026-10-25T0723Z', 'drop 2026-10-24T0723Z', 'keep 2026-10-18T0723Z',
    'keep 2026-10-11T0723Z', 'drop 2026-10-04T0723Z', 'drop 2026-09-27T0723Z', 'keep not-a-stamp'].join('\n'));
});

test('owner steps: every waiting feature in one annotation, the Cloudflare email binding included until CF_EMAIL_BINDING is 1', () => {
  const rows = JSON.stringify([{ key: 'meta', feature: 'Posting to Facebook', step: 'Admin > Settings > Meta publishing: enter the Page token.' }]);
  const waiting = run('scripts/deploy/owner-steps.sh', ['--offline'], { OWNER_STEPS_JSON: rows, CF_EMAIL_BINDING: '' });
  assert.match(waiting, /^::warning title=owner steps \(2 waiting\)::- Posting to Facebook: Admin > Settings > Meta publishing/);
  assert.match(waiting, /CF_EMAIL_BINDING = 1/);
  const set = run('scripts/deploy/owner-steps.sh', ['--offline'], { OWNER_STEPS_JSON: '[]', CF_EMAIL_BINDING: '1' });
  assert.equal(set.trim(), '::notice title=owner steps::nothing is waiting on an owner step');
});

test('the fee check: one annotation that says how many do not match, and never an amount, an owner, a car or an invoice number', () => {
  const audit = { month: 'November 2026', invoices: 3, owners: 1, total: '$1,610.25', by_owner: [{ owner: 'owner a1b2c3', invoices: 3, total: '$1,610.25' }] };
  const check = (problems: object[]) => run('scripts/deploy/fee-audit.sh', ['--offline'], { FEE_AUDIT_JSON: JSON.stringify({ ...audit, problems }) }).trim();
  assert.equal(check([]), '::notice title=fee check::November 2026: every invoice matches the agreement.');
  assert.equal(check([{ owner: 'owner a1b2c3', invoice: 'INV-1050', car: 'F-12', total: '$536.75', problem: 'no monthly fee' }]),
    '::warning title=fee check (1 to look at)::November 2026: invoices that do not match the agreement: 1. Nothing was changed; Admin > Money > Owner money > Debits shows which and why.');
  assert.match(run('scripts/deploy/fee-audit.sh', ['--offline'], { FEE_AUDIT_JSON: '' }), /::warning title=fee check::the owner invoices could not be read/);
});

test('stale emails: one notice with the counts by audience and code, never an address', () => {
  const j = JSON.stringify({ total: 3, waiting: 12, by_audience: { staff_admin: 2, renter: 1 }, by_code: [{ code: 'staff_review_received', n: 2 }, { code: 'renter_offer_ready', n: 1 }] });
  const out = run('scripts/deploy/outbox-stale.sh', ['--offline'], { OUTBOX_STALE_JSON: j }).trim();
  assert.equal(out, '::notice title=stale emails::3 emails skipped as stale in the last day (never sent late); 12 still waiting.%0ABy audience: staff_admin 2, renter 1%0ABy code:%0A- staff_review_received: 2%0A- renter_offer_ready: 1');
  assert.doesNotMatch(out, /@/);
  assert.match(run('scripts/deploy/outbox-stale.sh', ['--offline'], { OUTBOX_STALE_JSON: '' }), /::warning title=stale emails::/);
});

test('the email binding: 1, true, yes, on or EMAIL (any case) add it, once, and say so; anything else says why not', async () => {
  const { mkdtempSync, writeFileSync, readFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const d = mkdtempSync(join(tmpdir(), 'wr-'));
  const base = '{\n  "ai": { "binding": "AI" },\n  "vars": {}\n}\n';
  for (const v of ['EMAIL', 'email', '1', 'true', 'Yes', 'on']) {
    const f = join(d, `w-${v}.jsonc`); writeFileSync(f, base);
    assert.match(run('scripts/deploy/email-binding.sh', [f, 'production', v]), /::notice title=email::EMAIL binding added/, v);
    assert.match(readFileSync(f, 'utf8'), /"send_email": \[\{ "name": "EMAIL" \}\]/, v);
    assert.match(run('scripts/deploy/email-binding.sh', [f, 'production', v]), /already in wrangler\.jsonc/, `${v} twice`);
  }
  for (const v of ['', '0', 'no', 'EMAILS']) {
    const f = join(d, 'w-off.jsonc'); writeFileSync(f, base);
    assert.match(run('scripts/deploy/email-binding.sh', [f, 'production', v]), /::warning title=email::EMAIL binding NOT added: the repository variable CF_EMAIL_BINDING is/, v);
    assert.equal(readFileSync(f, 'utf8'), base, v);
  }
  // 2026-11-06: the file as wrangler-config.mjs rewrites it (plain JSON, "ai" over three lines) gets the binding too
  const rewritten = join(d, 'w-rewritten.json');
  writeFileSync(rewritten, JSON.stringify({ name: 'x', ai: { binding: 'AI' }, env: { staging: { ai: { binding: 'AI' } } } }, null, 2) + '\n');
  assert.match(run('scripts/deploy/email-binding.sh', [rewritten, 'production', 'EMAIL']), /EMAIL binding added/);
  const cfg = JSON.parse(readFileSync(rewritten, 'utf8')) as { send_email?: Array<{ name: string }>; env: { staging: { send_email?: unknown } } };
  assert.deepEqual(cfg.send_email, [{ name: 'EMAIL' }]);
  assert.equal(cfg.env.staging.send_email, undefined);
  const f = join(d, 'w-stg.jsonc'); writeFileSync(f, base);
  assert.match(run('scripts/deploy/email-binding.sh', [f, 'staging', 'EMAIL']), /production only/);
  // the owner-step list treats EMAIL as set
  assert.equal(run('scripts/deploy/owner-steps.sh', ['--offline'], { OWNER_STEPS_JSON: '[]', CF_EMAIL_BINDING: 'EMAIL' }).trim(), '::notice title=owner steps::nothing is waiting on an owner step');
});

test('phone alert keys: made only when the vault has no pair; a P-256 pair in base64url, never the same twice', () => {
  assert.equal(run('scripts/deploy/vapid.sh', ['need', '', '']).trim(), 'yes');
  assert.equal(run('scripts/deploy/vapid.sh', ['need', 'BPub', '']).trim(), 'yes', 'one alone cannot sign');
  assert.equal(run('scripts/deploy/vapid.sh', ['need', 'BPub', 'priv']).trim(), 'no', 'a stored pair is kept, never rotated');
  const [pub, priv] = run('scripts/deploy/vapid.sh', ['make']).trim().split(' ');
  assert.match(pub!, /^[A-Za-z0-9_-]{87}$/);
  assert.equal(Buffer.from(pub!, 'base64url')[0], 4, 'an uncompressed point');
  assert.match(priv!, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(run('scripts/deploy/vapid.sh', ['make']).trim(), `${pub} ${priv}`);
});

// 2026-12-04: Quo turned its webhook off on Dec 2: the website on the server had QUO_API_KEY but no QUO_WEBHOOK_SECRET
// (only the ci deploy job read it from the vault), so every delivery got 401
test('the website on the server never ships a Quo key without the webhook secret, and the secrets step gives both', () => {
  const env = { QUO_API_KEY: 'k', QUO_WEBHOOK_SECRET: '', CALLS_PROVIDER: 'off', GITHUB_ACTIONS: '' };
  const envfile = (e: Record<string, string>) => execFileSync('bash', [join(ROOT, 'scripts/deploy/web-vps.sh'), 'envfile', '/dev/null'], { encoding: 'utf8', stdio: 'pipe', env: { ...process.env, ...e } });
  assert.throws(() => envfile(env), (e: { stdout?: string }) => /QUO_WEBHOOK_SECRET is not/.test(String(e.stdout)));
  assert.match(envfile({ ...env, QUO_WEBHOOK_SECRET: 'whsec_x' }), /names written/);
  const sh = readFileSync(join(ROOT, 'scripts/deploy/supabase.sh'), 'utf8');
  const secrets = sh.slice(sh.indexOf('\nsecrets()'), sh.indexOf('\n}\n', sh.indexOf('\nsecrets()')));
  assert.match(secrets, /quo_webhook_secret:QUO_WEBHOOK_SECRET/);
  assert.match(secrets, /auth_sms_hook_secret:AUTH_SMS_HOOK_SECRET/);
});

// REQ-112: B2 of the guide named two GitHub secrets no workflow read, so the paste did nothing
test('owner setup guide: every GitHub secret it asks for is read by a workflow, and the Google client reaches the vault (REQ-112)', () => {
  const guide = readFileSync(join(ROOT, 'docs/runbooks/owner-setup-guide.md'), 'utf8');
  const dir = join(ROOT, '.github/workflows');
  const yml = readdirSync(dir).map((f) => readFileSync(join(dir, f), 'utf8')).join('\n');
  const asked = [...new Set([...guide.matchAll(/`([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)`/g)].map((m) => m[1]!))];
  assert.ok(asked.length > 20);
  assert.deepEqual(asked.filter((n) => !new RegExp(`(secrets|vars)\\.${n}\\b`).test(yml)), []);
  const sh = readFileSync(join(ROOT, 'scripts/deploy/supabase.sh'), 'utf8');
  assert.match(sh, /for gw in google_reviews_client_id:GOOGLE_REVIEWS_CLIENT_ID google_reviews_client_secret:GOOGLE_REVIEWS_CLIENT_SECRET; do/);
  // a pair already in the vault is never replaced: it is the one the live Google connection was made with
  assert.match(sh, /if \[ -n "\$gwi\$gws" \]; then\n\s+notice "Google OAuth client: kept/);
});

test('REQ-1179, REQ-1191: a certificate or key of several lines reaches the server on one line, never left out', async () => {
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const f = join(mkdtempSync(join(tmpdir(), 'env-')), 'web.env');
  const pem = '-----BEGIN PRIVATE KEY-----\nab\ncd\n-----END PRIVATE KEY-----\n';
  const out = execFileSync('bash', [join(ROOT, 'scripts/deploy/web-vps.sh'), 'envfile', f], { encoding: 'utf8', env: { ...process.env, CALLS_PROVIDER: 'off', QUO_API_KEY: '', POSTGRID_API_KEY: 'k1', WALLET_PASS_KEY: pem } });
  assert.doesNotMatch(out, /left out/);
  // REQ-1552: the cheque key reaches the server too, from its own GitHub secret
  assert.match(readFileSync(f, 'utf8'), /^POSTGRID_API_KEY='?k1'?$/m);
  assert.match(readFileSync(join(ROOT, '.github/workflows/deploy-vps.yml'), 'utf8'), /POSTGRID_API_KEY: \$\{\{ secrets\.POSTGRID_API_KEY \}\}/);
  for (const n of ['WALLET_PASS_KEY']) assert.ok(readFileSync(f, 'utf8').includes(`${n}='${pem.trim().replace(/\n/g, '\\n')}'\n`), n);
});

test('REQ-661, REQ-732: no deploy gives the website the Gemini key, so the site cannot spend on Google AI', () => {
  for (const f of ['scripts/deploy/web-vps.sh', '.github/workflows/deploy-vps.yml', '.github/workflows/ci.yml']) {
    const text = readFileSync(join(ROOT, f), 'utf8').split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
    assert.doesNotMatch(text, /GEMINI_API_KEY/, `${f} still passes GEMINI_API_KEY`);
  }
});

test('REQ-683: on the company server the public photos come from the site\'s own address, never the API host', () => {
  const yml = readFileSync(join(ROOT, '.github/workflows/deploy-vps.yml'), 'utf8');
  assert.match(yml, /NEXT_PUBLIC_VEHICLE_PHOTOS_URL="\$\{PHOTOS_URL:-\$APP_URL\/storage\/v1\/object\/public\/vehicle-public\}"/);
  assert.match(yml, /APP_URL: https:\/\/carmacars\.ca/);
});

test('every file the deploy copies beside an Edge Function exists (a dead-code sweep once deleted one: email-combine.ts)', () => {
  const sh = readFileSync(join(ROOT, 'scripts/deploy/supabase.sh'), 'utf8');
  const copied = [...sh.matchAll(/cp "\$ROOT\/([^"]+)"/g)].map((m) => m[1]!);
  assert.ok(copied.length >= 5, 'the deploy copies the function files with cp "$ROOT/..."');
  const missing = copied.filter((p) => { try { readFileSync(join(ROOT, p)); return false; } catch { return true; } });
  assert.deepEqual(missing, []);
});

test('the deploy builds the emails from emails/src before it loads them (the built templates are not committed)', () => {
  const sh = readFileSync(join(ROOT, 'scripts/deploy/supabase.sh'), 'utf8');
  const build = sh.indexOf('node build.mjs'), load = sh.indexOf('email-templates-sql.mjs" "$off"');
  assert.ok(build > 0 && load > build, 'templates() runs emails/build.mjs, then loads');
  const ci = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8');
  // the AI review jobs (REQ-789) only read the diff and never load an email
  const jobs = ci.replace(/^  ai-[a-z-]+:\n(?:(?:    .*|)\n)*/gm, '');
  assert.equal(jobs.split('uses: actions/checkout@v4').length - 1, jobs.split('run: node emails/build.mjs').length - 1, 'every CI job builds the emails after checkout');
});

test('REQ-1378: the deploy never runs the baseline: a history without every folded migration stops it before any SQL', () => {
  const names = (p: string) => readFileSync(join(ROOT, p), 'utf8').split('\n').filter(Boolean).map((f) => f.slice(0, 4));
  const folded = names('supabase/migrations-folded.txt');
  assert.ok(folded.length > 1000 && ['0001', '0002', '0003'].every((v) => folded.includes(v)), 'the three baseline numbers are folded ones');
  const files = readdirSync(join(ROOT, 'supabase/migrations')).map((f) => f.slice(0, 4));
  // migrate() itself, with a database that only answers with the given history
  const migrate = (applied: string[]) => execFileSync('bash', ['-c', `set -euo pipefail
source <(sed -n '/^migrate() {/,/^}/p' "$ROOT/scripts/deploy/supabase.sh")
die() { echo "DIE $1"; exit 0; }; log() { echo "$1"; }; notice() { :; }; settings_defaults() { :; }; fresh_api_sessions() { :; }
sbq() { case "$1" in "select version"*) cat "$HISTORY" ;; *) echo '[{"n":0}]' ;; esac; }
sbq_file() { :; }
migrate`], { encoding: 'utf8', env: { ...process.env, ROOT, HISTORY: history(applied) } });
  const dir = mkdtempSync(join(tmpdir(), 'history-'));
  const history = (v: string[]) => { writeFileSync(join(dir, 'h.json'), JSON.stringify(v.map((version) => ({ version })))); return join(dir, 'h.json'); };
  assert.match(migrate([]), /^DIE The migration history lacks folded migrations \(0001 0002/);
  assert.match(migrate(folded.filter((v) => v !== '5170')), /^DIE [^(]+\(5170 \)/);
  const out = migrate([...folded, ...files.slice(0, -1)]);
  assert.match(out, new RegExp(`^applying ${files.at(-1)}_`));
  assert.equal(out.match(/^applying /gm)?.length, 1, 'only the one new migration runs');
});

test('our CI runner takes no job from a pull request or a fork (REQ-088)', () => {
  const ours = { repository: { full_name: 'carmacars/carmacars' } };
  const takes = (event: string, payload: object, repo = 'carmacars/carmacars') => {
    const file = join(mkdtempSync(join(tmpdir(), 'guard-')), 'event.json');
    writeFileSync(file, JSON.stringify(payload));
    try { run('infra/vps/scripts/ci-runner-job-guard.sh', [], { GITHUB_REPOSITORY: repo, GITHUB_EVENT_NAME: event, GITHUB_EVENT_PATH: file }); return true; } catch { return false; }
  };
  for (const event of ['push', 'schedule', 'workflow_dispatch']) assert.equal(takes(event, ours), true, event);
  assert.equal(takes('workflow_run', { ...ours, workflow_run: { head_repository: { full_name: 'carmacars/carmacars' } } }), true);
  assert.equal(takes('workflow_run', { ...ours, workflow_run: { head_repository: { full_name: 'someone/carmacars' } } }), false);
  for (const event of ['pull_request', 'pull_request_target', 'issue_comment', '']) assert.equal(takes(event, ours), false, event);
  assert.equal(takes('push', { ...ours, pull_request: {} }), false);
  assert.equal(takes('push', ours, 'someone/carmacars'), false);
});

test('REQ-1387: the website goes live only after its database, and skips its own tests only when this run did them', () => {
  const wf = (f: string) => readFileSync(join(ROOT, '.github/workflows', f), 'utf8');
  const ci = wf('ci.yml'), vps = wf('deploy-vps.yml');
  const deploy = ci.slice(ci.indexOf('\n  deploy:\n'));
  assert.match(deploy, /needs: \[fast, db-suite, full, ai-review, ai-review-push\]/);
  const start = deploy.indexOf('gh workflow run deploy-vps.yml');
  assert.ok(start > deploy.indexOf('scripts/deploy/supabase.sh migrate') && deploy.indexOf('scripts/deploy/supabase.sh migrate') > 0, 'the migrations come first');
  assert.match(deploy.slice(start, start + 260), /-f tested=\$\{\{ inputs\.checks && !inputs\.e2e_grep && github\.sha \|\| '' \}\}/, 'a run without every check never says it tested the build');
  assert.match(deploy.slice(start - 260, start), /steps\.migrate\.outcome == 'success'/, 'failed migrations start no website');
  assert.match(vps, /if: inputs\.tested && inputs\.tested != github\.sha\n(?:[^\n]*\n){3}\s+exit 1/, 'a commit pushed after the checks is not shipped');
  assert.match(vps, /inputs\.action == 'deploy' && !inputs\.tested/, 'an untested build is tested first');
});

test('REQ-1387: needs-base.txt names release files that exist, each once', () => {
  const list = readFileSync(join(ROOT, 'supabase/tests/needs-base.txt'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#'));
  const files = new Set(readdirSync(join(ROOT, 'supabase/tests')));
  assert.deepEqual(list.filter((f, i) => !f.startsWith('99_') || !files.has(f) || list.indexOf(f) !== i), []);
});

// The server image copies the entry's own modules one by one (infra/vps/web/Dockerfile). A module missing there passes every
// build and stops the server at its start, so every file the entry loads has to be under a copied path.
const WEB = join(ROOT, 'web');

test('server image: every file the entry loads is copied into it', () => {
  const copied = [...readFileSync(join(ROOT, 'infra/vps/web/Dockerfile'), 'utf8')
    .matchAll(/^COPY --from=build --chown=node:node \/src\/((?:src|scripts)\/\S+) /gm)].map((m) => m[1]);
  const seen = new Set<string>();
  const missing: string[] = [];
  const walk = (file: string): void => {
    if (seen.has(file)) return;
    seen.add(file);
    if (!copied.some((c) => file === c || file.startsWith(`${c}/`))) missing.push(file);
    const code = readFileSync(join(WEB, file), 'utf8');
    // `import type` and `export type` are removed before Node loads the file
    for (const m of code.matchAll(/^\s*(?:import|export)\s+(?!type\s)(?:[^'";]*?\sfrom\s+)?'(\.[^']+)'|\bimport\(\s*'(\.[^']+)'\s*\)/gm)) {
      const next = posix.join(posix.dirname(file), m[1] ?? m[2] ?? '');
      if (existsSync(join(WEB, next))) walk(next);
      else missing.push(`${file} -> ${next}`);
    }
  };
  walk('scripts/vps-server.mjs');
  assert.ok(seen.size > 10, 'the walk followed the imports');
  assert.deepEqual(missing, []);
});
