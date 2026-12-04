import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { CONFUSING, PREFILL, TIP_KEYS, tipFor } from './field-help.ts';
import { INFO } from './text.ts';

// REQ-357: the lists the crawl uses are consistent with the catalog and the routes.
test('field help: a confusing label is recognized, a plain one is not', () => {
  for (const l of ['Deposit', 'Deductible (CAD)', 'Revenue share', 'OPCF 27 policy number', 'Odometer at pickup', 'VIN', 'Lead time']) assert.ok(CONFUSING.test(l), l);
  for (const l of ['First name', 'Email', 'Mobile number', 'City', 'Notes']) assert.ok(!CONFUSING.test(l), l);
});
test('field help: every tip key a label points to exists in the catalog', () => {
  for (const [, k] of TIP_KEYS) assert.ok(INFO[k], `${k} is in the info catalog`);
  assert.equal(tipFor('Refundable deposit'), 'deposit');
  assert.equal(tipFor('First name'), undefined);
});
test('field help: every pre-fill form is a page of the site and names where its data comes from', () => {
  const app = new URL('../../app/', import.meta.url);
  for (const f of PREFILL) {
    const seg = f.path.split('/').filter(Boolean);
    const dir = seg.length ? seg.slice(0, seg[0] === 'book' || seg[0] === 'cars' ? 1 : seg.length) : [];
    const folder = new URL(`${dir.join('/')}/`, app);
    assert.ok(existsSync(folder), `${f.path} has a folder under src/app`);
    assert.ok(f.fields.length > 0);
    for (const x of f.fields) assert.match(x.source, /^[a-z]+\.[a-z_]+$/, `${f.path} ${x.label} names its source`);
  }
});
test('field help: the request form carries the labels the crawl looks for', () => {
  const wizard = readFileSync(new URL('../booking/RequestWizard.tsx', import.meta.url), 'utf8');
  for (const l of ['First name', 'Last name', 'Email', 'Mobile number']) assert.ok(wizard.includes(`>${l}<`) || wizard.includes(`>${l}`), l);
});
