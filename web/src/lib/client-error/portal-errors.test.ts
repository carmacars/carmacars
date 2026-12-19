// REQ-248: a forced error on a public page and on each portal shows the same panel: whose fault, retry, phone and email.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { causeOf, readContact, dialable, retryDelayS } from './recover.ts';

const src = (p: string) => fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('REQ-248: every page and portal error boundary draws the ErrorPanel', () => {
  for (const f of ['app/error.tsx', 'app/global-error.tsx']) assert.match(src(f), /<ErrorPanel /, f);
  for (const d of ['account', 'admin', 'investor', 'owner', 'staff']) assert.match(src(`app/${d}/error.tsx`), /PortalError|ErrorPanel/, d);
  assert.match(src('components/ui/PortalError.tsx'), /<ErrorPanel /);
});

test('REQ-248: the panel names whose fault it is, retries, and shows the phone and email', () => {
  const p = src('lib/client-error/ErrorPanel.tsx');
  assert.match(p, /This is on our side, not your device/);
  assert.match(p, /This page hit an error on your device/);
  assert.match(p, /What you typed is kept/);
  assert.match(p, /window\.location\.reload\(\)/);
  assert.match(p, /href=\{`tel:\$\{tel\}`\}/);
  assert.match(p, /href=\{`mailto:\$\{contact\.email\}`\}/);
});

test('REQ-248: the cause, the retry wait and the contact come out right', () => {
  assert.equal(causeOf({ message: 'Timed out acquiring connection from connection pool' }), 'server');
  assert.equal(causeOf({ message: 'x is not a function' }), 'device');
  assert.ok(retryDelayS(3) > retryDelayS(0));
  assert.equal(dialable('(289) 312-5991'), '+12893125991');
  const meta = { querySelector: () => ({ getAttribute: (n: string) => (n === 'content' ? '289-312-5991|info@example.test' : null) }) };
  assert.ok(readContact(meta).phone.length > 0);
});
