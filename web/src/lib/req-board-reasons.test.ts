import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// REQ-530: the progress board lists every requirement, and no not-done item lacks a reason. The 21 below had none on Dec 22
// 2026; the list only shrinks (give the item a Proof line that says why it is not done, then delete its id here).
const NO_REASON_YET = new Set(['REQ-120', 'REQ-122', 'REQ-125', 'REQ-212', 'REQ-270', 'REQ-284', 'REQ-291', 'REQ-302', 'REQ-334', 'REQ-526', 'REQ-527', 'REQ-529', 'REQ-538',
  'REQ-1235', 'REQ-1236', 'REQ-1237', 'REQ-1241', 'REQ-1249', 'REQ-1250', 'REQ-1254', 'REQ-1255']);
const board = JSON.parse(readFileSync(new URL('../generated/requirements-board.json', import.meta.url), 'utf8')) as Array<{ id: string; status: string; reason: string }>;
const reqs = JSON.parse(readFileSync(new URL('../../../docs/owner/requirements.json', import.meta.url), 'utf8')) as Array<{ id: string }>;

describe('the progress board (REQ-530)', () => {
  it('lists every requirement', () => {
    const ids = new Set(board.map((b) => b.id));
    assert.deepEqual(reqs.filter((r) => !ids.has(r.id)).map((r) => r.id), []);
  });
  it('every not-done item has a reason, except the baseline, which only shrinks', () => {
    const bare = board.filter((b) => b.status !== 'done' && !String(b.reason ?? '').trim()).map((b) => b.id);
    assert.deepEqual(bare.filter((id) => !NO_REASON_YET.has(id)), [], 'a new not-done item has no reason: add a Proof line');
    assert.deepEqual([...NO_REASON_YET].filter((id) => !bare.includes(id)), [], 'these now have a reason: delete them from NO_REASON_YET');
  });
});
