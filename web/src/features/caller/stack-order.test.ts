// REQ-1178 (owner Dec 15: the guide pop-up is in the way or stuck behind other pop-ups during a call): the call panel and the
// phone sit above the guide card, and the guide offer moves out of the call panel's corner. node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p: string) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const z = (css: string, sel: string) => Number(new RegExp(`${sel.replace(/[.]/g, '\\.')}\\s*\\{[^}]*?z-index:\\s*(\\d+)`).exec(css)?.[1]);

test('call panel and phone are above the guide card', () => {
  const guide = read('../guide-me/guide-me.css'), caller = read('./caller.css'), phone = read('../phone/phone.css');
  const g = z(guide, '.gm-card');
  assert.ok(g > 0);
  assert.ok(z(caller, '.cpop') > g, '.cpop above .gm-card');
  assert.ok(z(phone, '.vc') > g, '.vc above .gm-card');
  assert.ok(z(phone, '.vc-bar') > g, '.vc-bar above .gm-card');
});

test('the guide offer leaves the call corner while a call panel is open', () => {
  assert.match(read('../guide-me/guide-me.css'), /body:has\(\.cpop, \.vc\) \.gm-card--offer \{[^}]*top:/);
});
