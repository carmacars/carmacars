import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authUnavailable } from './transient.ts';

test('REQ-716: an unreachable sign-in service is not a signed-out person', () => {
  assert.equal(authUnavailable({ name: 'AuthRetryableFetchError', message: 'fetch failed', status: 0 }), true);
  assert.equal(authUnavailable({ status: 503, message: 'Service Unavailable' }), true);
  assert.equal(authUnavailable({ message: 'request timed out' }), true);
  assert.equal(authUnavailable({ status: 401, message: 'invalid JWT' }), false);
  assert.equal(authUnavailable({ status: 403, message: 'session not found' }), false);
  assert.equal(authUnavailable(null), false);
});
