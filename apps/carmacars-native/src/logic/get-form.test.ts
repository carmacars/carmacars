import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { formQuery, formStart, tickKey, withValue } from './get-form.ts';

test('REQ-1039: boxes of one name are ticked and sent one by one', () => {
  const box = (value: string, checked = false) => ({ t: 'el', tag: 'input', kids: [], a: { type: 'checkbox', name: 'method', value, ...(checked ? { checked } : {}) } });
  const form = { t: 'el', tag: 'form', kids: [{ t: 'el', tag: 'input', kids: [], a: { type: 'hidden', name: 'tab', value: 'day' } }, box('card', true), box('cash')] };
  const v = formStart(form as never);
  assert.equal(v[tickKey('method', 'cash')], undefined);
  assert.equal(formQuery({ ...v, [tickKey('method', 'cash')]: 'cash', q: '' }), 'tab=day&method=card&method=cash');
  assert.equal(formQuery({ ...v, [tickKey('method', 'card')]: '' }), 'tab=day');
});

test('REQ-1323: a filter form keeps its fields: only a row of links is drawn as chips', () => {
  // a value told again changes nothing, or a form with a date field draws itself without end
  const v = withValue({}, 'from', '');
  assert.equal(withValue(v, 'from', ''), v);
  assert.deepEqual(withValue(v, 'from', '2026-12-25'), { from: '2026-12-25' });
  assert.match(readFileSync(path.join(import.meta.dirname, '../ui/screen/render.tsx'), 'utf8'), /tag !== 'form' && \(c\.includes\('adm-filters'\)[^\n]*<Chips/);
});
