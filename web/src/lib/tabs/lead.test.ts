import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeBrowser } from './fake-browser.ts';
import { tabLead } from './lead.ts';

// REQ-763: one tab of a browser leads; the lead passes to a waiting tab when it closes.
const tick = () => new Promise((r) => setTimeout(r, 5));

test('the first tab leads, the others follow, and the lead passes on when it closes', async () => {
  const b = fakeBrowser();
  const roles: string[][] = [[], [], []];
  const tabs = [0, 1, 2].map((i) => tabLead('cc-x', b, (r) => roles[i]!.push(r), () => {}));
  await tick();
  assert.deepEqual(tabs.map((t) => t.role()), ['lead', 'follow', 'follow']);
  tabs[0]!.close();
  await tick();
  assert.equal(tabs[1]!.role(), 'lead', 'the next waiting tab takes over');
  assert.equal(tabs[2]!.role(), 'follow');
  assert.deepEqual(roles[1], ['follow', 'lead']);
  for (const t of tabs) t.close();
});

test('the lead knows whether other tabs wait, and messages reach the other tabs only', async () => {
  const b = fakeBrowser();
  const got: string[] = [];
  const a = tabLead('cc-y', b, () => {}, (m) => got.push(`a:${m.t}`));
  const c = tabLead('cc-y', b, () => {}, (m) => got.push(`c:${m.t}`));
  await tick();
  assert.equal(a.others(), true);
  a.post({ t: 'state' });
  c.post({ t: 'hello' });
  await tick();
  assert.deepEqual(got.sort(), ['a:hello', 'c:state']);
  a.close(); c.close();
});

test('without Web Locks every tab runs the job (solo)', async () => {
  const roles: string[] = [];
  const t = tabLead('cc-z', { locks: null, channel: null }, (r) => roles.push(r), () => {});
  await tick();
  assert.equal(t.role(), 'solo');
  assert.deepEqual(roles, ['solo']);
});
