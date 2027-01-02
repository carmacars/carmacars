import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// REQ-1272: the pass of the suspended-pay page is one of these signed tokens
const js = (s: string) => ({ url: `data:text/javascript,${encodeURIComponent(s)}`, shortCircuit: true });
registerHooks({ resolve: (s, c, next) => s === 'server-only' ? js('') : s === '@/lib/env' ? js("export const env = () => ({ LINK_SIGNING_KEY: 'test-only' });")
  : s.startsWith('@/') ? next(new URL(`../${s.slice(2)}.ts`, import.meta.url).href, c) : next(s, c) });
const { signToken, readToken } = await import('./links.ts');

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
