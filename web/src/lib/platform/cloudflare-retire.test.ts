import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// REQ-164 (Nov 28): with the site on the company's server (WEB_LIVE_ON=vps), the CI deploy builds and deploys no Worker and
// creates nothing for it on Cloudflare; the free inbound email forwarder still goes out with deploy-vps.
// docs/changes/2026-11-28-cloudflare-retire.md
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..');
const wf = (f: string) => readFileSync(join(ROOT, '.github/workflows', f), 'utf8');

/** The `if:` line of the step with this name in a workflow (the line right after `- name:`), or null. */
function stepIf(yml: string, name: string): string | null {
  const lines = yml.split('\n');
  const i = lines.findIndex((l) => l.trim() === `- name: ${name}`);
  assert.ok(i >= 0, `step "${name}" exists`);
  const next = lines[i + 1]?.trim() ?? '';
  return next.startsWith('if:') ? next : null;
}

test('ci.yml deploy: no Worker build, Worker deploy or Cloudflare resources when the site is on the server', () => {
  const ci = wf('ci.yml');
  for (const name of ['Build the Worker', 'Deploy the Worker (with its secrets)',
    'Cloudflare token, page cache and file storage (R2, KV, D1), Turnstile, DNS for the custom domains']) {
    assert.equal(stepIf(ci, name), "if: env.WEB_LIVE_ON != 'vps'", name);
  }
  assert.equal(stepIf(ci, 'The Worker is retired (WEB_LIVE_ON=vps)'), "if: env.WEB_LIVE_ON == 'vps'");
  // the files stay in Supabase Storage, so the photos step never writes to R2 with wrangler
  assert.match(ci, /echo "STORAGE_PROVIDER=supabase" >> "\$GITHUB_ENV"/);
  // the only Worker deploy commands in ci.yml are inside the gated step
  const deploys = ci.split('\n').filter((l) => /opennextjs-cloudflare deploy|wrangler deploy/.test(l));
  assert.equal(deploys.length, 2);
});

test('deploy-vps.yml still deploys the free inbound email forwarder', () => {
  const v = wf('deploy-vps.yml');
  assert.match(v, /- name: Inbound email forwarder \(a Worker on Cloudflare's free plan\)/);
  assert.match(v, /scripts\/deploy\/web-vps\.sh forwarder/);
  // the forwarder's config has no binding, route or cron (nothing paid)
  const fw = readFileSync(join(ROOT, 'infra/cloudflare/email-forwarder/wrangler.jsonc'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  const cfg = JSON.parse(fw) as Record<string, unknown>;
  for (const k of ['routes', 'triggers', 'ai', 'r2_buckets', 'kv_namespaces', 'd1_databases', 'durable_objects']) assert.equal(cfg[k], undefined, k);
});
