import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoHoldStep, placeSavedHold } from './deposit-auto.ts';

test('an authorized hold is recorded', () => {
  assert.deepEqual(autoHoldStep({ status: 'requires_capture' }), { next: 'settle' });
  assert.deepEqual(autoHoldStep({ status: 'succeeded' }), { next: 'settle' });
});

test('a decline is a failure with the bank\'s reason; nothing to cancel', () => {
  assert.deepEqual(autoHoldStep({ status: 'requires_payment_method', lastError: 'Your card was declined.' }), { next: 'failed', reason: 'Your card was declined.', cancel: false });
});

test('the bank wants the renter: failed, and the waiting authorization is cancelled', () => {
  assert.deepEqual(autoHoldStep({ status: 'requires_action' }), { next: 'failed', reason: 'the bank wants the renter to approve the hold', cancel: true });
});

test('Stripe threw: authentication required or the message', () => {
  assert.equal((autoHoldStep(null, Object.assign(new Error('This payment requires authentication'), { code: 'authentication_required' })) as { reason: string }).reason, 'the bank wants the renter to approve the hold');
  assert.equal((autoHoldStep(null, new Error('Your card has insufficient funds.')) as { reason: string }).reason, 'Your card has insufficient funds.');
  assert.equal((autoHoldStep(null, null) as { reason: string }).reason, 'Stripe could not be reached');
});

test('REQ-1293: a saved-card hold is refused only when it can no longer be placed', async () => {
  const held = { id: 'i1', status: 'requires_capture' }; const no = { id: 'i1', status: 'requires_payment_method', lastError: 'Declined.' };
  const run = (answers: Array<typeof no | typeof held | Error>, cancelFails = false, final = false) => {
    let n = 0; const cancelled: string[] = [];
    return placeSavedHold(async () => { const a = answers[n++]!; if (a instanceof Error) throw a; return a; },
      async (id) => { if (cancelFails) throw new Error('timeout'); cancelled.push(id); }, final).then((r) => ({ next: r.next, reason: 'reason' in r ? r.reason : undefined, asked: n, cancelled }));
  };
  const http = (status: number, code = '') => Object.assign(new Error('x'), { status, code });
  assert.deepEqual(await run([held]), { next: 'settle', reason: undefined, asked: 1, cancelled: [] });
  assert.deepEqual(await run([new Error('timeout'), held]), { next: 'settle', reason: undefined, asked: 2, cancelled: [] }, 'a lost answer is asked again');
  assert.deepEqual(await run([no]), { next: 'failed', reason: 'Declined.', asked: 1, cancelled: ['i1'] });
  assert.equal((await run([no], true)).next, 'unclear', 'not cancelled: it may still be placed');
  assert.equal((await run([http(502), http(400, 'duplicate_request')])).next, 'unclear');
  const used = { ...no, lastErrorCode: 'duplicate_request' };
  assert.deepEqual(await run([http(502), used]), { next: 'unclear', reason: undefined, asked: 2, cancelled: [] }, 'the bank may still be deciding: never cancelled');
  assert.deepEqual((await run([used], false, true)).cancelled, ['i1'], 'minutes later: ended for certain');
  assert.equal((await run([http(400, 'duplicate_request')], false, true)).next, 'failed');
  assert.equal((await run([http(400)])).next, 'failed', 'refused before a payment existed');
});
