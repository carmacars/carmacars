import test from 'node:test';
import assert from 'node:assert/strict';
import { formQuery, formStart, tickKey } from './get-form.ts';

test('REQ-1039: boxes of one name are ticked and sent one by one', () => {
  const box = (value: string, checked = false) => ({ t: 'el', tag: 'input', kids: [], a: { type: 'checkbox', name: 'method', value, ...(checked ? { checked } : {}) } });
  const form = { t: 'el', tag: 'form', kids: [{ t: 'el', tag: 'input', kids: [], a: { type: 'hidden', name: 'tab', value: 'day' } }, box('card', true), box('cash')] };
  const v = formStart(form as never);
  assert.equal(v[tickKey('method', 'cash')], undefined);
  assert.equal(formQuery({ ...v, [tickKey('method', 'cash')]: 'cash', q: '' }), 'tab=day&method=card&method=cash');
  assert.equal(formQuery({ ...v, [tickKey('method', 'card')]: '' }), 'tab=day');
});
