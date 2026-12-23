import assert from 'node:assert/strict';
import { test } from 'node:test';
import { routeTitle } from './route-title.ts';

// REQ-1116: the owner partner page showed "owner/partner/index" in its title bar.
test('a pushed page with no title gets a plain one from its route', () => {
  assert.equal(routeTitle('owner/partner/index'), 'Partner');
  assert.equal(routeTitle('staff/field-jobs/[id]'), 'Field jobs');
  assert.equal(routeTitle('(tabs)/index'), '');
  assert.equal(routeTitle('s/[...path]'), '');
});
