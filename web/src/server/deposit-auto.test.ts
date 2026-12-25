import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoHoldStep, placeSavedHold, releaseHold, replaceHold } from './deposit-auto.ts';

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
  const run = (answers: Array<typeof no | typeof held | Error>, cancelFails = false, earlier?: () => Promise<typeof no | typeof held | null>) => {
    let n = 0; const cancelled: string[] = [];
    return placeSavedHold(async () => { const a = answers[n++]!; if (a instanceof Error) throw a; return a; },
      async (id) => { if (cancelFails) throw new Error('timeout'); cancelled.push(id); }, earlier).then((r) => ({ next: r.next, reason: 'reason' in r ? r.reason : undefined, asked: n, cancelled }));
  };
  const http = (status: number, code = '') => Object.assign(new Error('x'), { status, code });
  assert.deepEqual(await run([held]), { next: 'settle', reason: undefined, asked: 1, cancelled: [] });
  assert.deepEqual(await run([new Error('timeout'), held]), { next: 'settle', reason: undefined, asked: 2, cancelled: [] }, 'a lost answer is asked again');
  assert.deepEqual(await run([no]), { next: 'failed', reason: 'Declined.', asked: 1, cancelled: ['i1'] });
  assert.equal((await run([no], true)).next, 'unclear', 'not cancelled: it may still be placed');
  assert.equal((await run([http(502), http(400, 'duplicate_request')])).next, 'unclear');
  const used = { ...no, lastErrorCode: 'duplicate_request' };
  assert.deepEqual(await run([http(502), used]), { next: 'unclear', reason: undefined, asked: 2, cancelled: [] }, 'the bank may still be deciding: never cancelled');
  assert.deepEqual((await run([used], false, async () => null)).cancelled, ['i1'], 'minutes later: ended for certain');
  assert.equal((await run([http(400, 'duplicate_request')], false, async () => null)).next, 'failed');
  // REQ-946: refused when asked again, but the earlier ask may have placed the hold
  assert.equal((await run([http(400)], false, async () => held)).next, 'settle', 'the earlier hold is the answer');
  assert.deepEqual(await run([http(400)], false, async () => no), { next: 'failed', reason: 'Declined.', asked: 1, cancelled: ['i1'] });
  assert.equal((await run([http(400)], false, async () => { throw http(500); })).next, 'unclear', 'not looked up: never called refused');
  assert.equal((await run([http(400)])).next, 'failed', 'refused before a payment existed');
});

test('REQ-946: the old hold is released only after the new one is authorized and recorded', async () => {
  const run = async (o: { charge?: () => Promise<{ id: string; status: string; lastError?: string }>; record?: Awaited<ReturnType<Parameters<typeof replaceHold>[0]['record']>> | Error; cancel?: string }) => {
    const did: string[] = [];
    const r = await replaceHold({
      charge: o.charge ?? (async () => { did.push('hold new'); return { id: 'new', status: 'requires_capture' }; }),
      record: async (a) => { did.push('intent' in a ? 'record' : `refused: ${a.reason}`); if (o.record instanceof Error) throw o.record; return o.record ?? { ok: true, release: 'old' }; },
      cancel: async (id) => { did.push(`release ${id}`); if (o.cancel === 'lost') throw new Error('timeout'); return { status: o.cancel ?? 'canceled' }; },
      read: async () => ({ status: 'requires_capture' }), released: async () => { did.push('done'); }
    });
    return { ok: r.ok, unclear: !!r.unclear, waiting: !!r.release_waiting, did };
  };
  assert.deepEqual(await run({}), { ok: true, unclear: false, waiting: false, did: ['hold new', 'record', 'release old', 'done'] });
  assert.deepEqual((await run({ charge: async () => ({ id: 'new', status: 'requires_payment_method', lastError: 'Declined.' }), record: { ok: false } })).did, ['release new', 'refused: Declined.'], 'a refusal never releases the old hold');
  assert.deepEqual(await run({ charge: async () => { throw new Error('timeout'); } }), { ok: false, unclear: true, waiting: false, did: [] }, 'no answer: nothing recorded, nothing released');
  assert.deepEqual(await run({ record: new Error('database away') }), { ok: false, unclear: true, waiting: false, did: ['hold new', 'record'] }, 'not recorded for certain: both holds stay for the job');
  assert.deepEqual(await run({ record: { ok: false, release: 'new' } }), { ok: false, unclear: false, waiting: false, did: ['hold new', 'record', 'release new', 'done'] }, 'not needed any more: the new one goes back');
  assert.deepEqual(await run({ cancel: 'lost' }), { ok: true, unclear: false, waiting: true, did: ['hold new', 'record', 'release old'] }, 'the release is asked again by the job');
  assert.equal((await run({ cancel: 'requires_capture' })).waiting, true);
});

test('REQ-946: a release ends when nothing is left to release, and is asked again otherwise', async () => {
  const run = async (cancel: string | Error, read: string | Error = 'requires_capture') => {
    const told: string[] = []; const say = async (s: string | Error) => { if (s instanceof Error) throw s; return { status: s }; };
    return [await releaseHold({ cancel: () => say(cancel), read: () => say(read), released: async (s) => { told.push(s); } }, 'old'), ...told];
  };
  const http = (status: number) => Object.assign(new Error('x'), { status });
  assert.deepEqual(await run('canceled'), [true, 'canceled']);
  assert.deepEqual(await run(http(400), 'canceled'), [true, 'canceled'], 'refused because it is released already');
  assert.deepEqual(await run(http(400), 'succeeded'), [true, 'succeeded'], 'captured: Finance is told by the database');
  assert.deepEqual(await run(http(404), http(404)), [true, 'gone']);
  assert.deepEqual(await run(http(400)), [false]);
  assert.deepEqual(await run(http(500), http(500)), [false]);
});
