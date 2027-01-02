import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { LOCAL_LINK_KEY, pickLinkSecret } from './link-secret.ts';

test('the configured key always wins', () => {
  for (const APP_ENV of ['local', 'staging', 'production']) assert.equal(pickLinkSecret({ LINK_SIGNING_KEY: 'k'.repeat(32), LOCAL_AUTH_SECRET: 'other', APP_ENV }), 'k'.repeat(32));
});

test('the fixed local key signs only on a local run', () => {
  assert.equal(pickLinkSecret({ APP_ENV: 'local' }), LOCAL_LINK_KEY);
  assert.equal(pickLinkSecret({}), LOCAL_LINK_KEY);
  assert.equal(pickLinkSecret({ APP_ENV: 'staging' }), undefined);
  assert.equal(pickLinkSecret({ APP_ENV: 'production' }), undefined);
});

test('staging may fall back to its own secret, production never', () => {
  assert.equal(pickLinkSecret({ APP_ENV: 'staging', LOCAL_AUTH_SECRET: 's'.repeat(32) }), 's'.repeat(32));
  assert.equal(pickLinkSecret({ APP_ENV: 'production', LOCAL_AUTH_SECRET: 's'.repeat(32) }), undefined);
});

// REQ-1272: the pass of the suspended-pay page is one of these signed tokens
const js = (s: string) => ({ url: `data:text/javascript,${encodeURIComponent(s)}`, shortCircuit: true });
registerHooks({ resolve: (s, c, next) => s === 'server-only' ? js('') : s === '@/lib/env' ? js("export const env = () => ({ LINK_SIGNING_KEY: 'test-only' });")
  : s.startsWith('@/') ? next(new URL(`../../${s.slice(2)}.ts`, import.meta.url).href, c) : next(s, c) });
const { signToken, readToken } = await import('../../server/links.ts');

test('a pass opens only for its purpose, unchanged and before its time is up', async () => {
  const t = await signToken('suspended-pay', { u: 'a' }, 60);
  assert.equal((await readToken<{ u: string }>('suspended-pay', t))?.u, 'a');
  assert.equal(await readToken('upload', t), null);
  const [body, sig] = t.split('.') as [string, string];
  const other = (await signToken('suspended-pay', { u: 'b' }, 60)).split('.')[0];
  assert.equal(await readToken('suspended-pay', `${other}.${sig}`), null);
  assert.equal(await readToken('suspended-pay', body), null);
  assert.equal(await readToken('suspended-pay', await signToken('suspended-pay', { u: 'a' }, -1)), null);
  assert.equal(await readToken('suspended-pay', undefined), null);
});
