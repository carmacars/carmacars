import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { areas, counts, filter, type Req } from './model.ts';

const mk = (id: string, status: Req['status'], reason = '', area = '1. A'): Req => ({ id, title: `T ${id}`, area, status, asked: '', done_when: 'x', reason, test: '' });

test('progress board: counts, areas and filters', () => {
  const rs = [mk('REQ-001', 'done'), mk('REQ-002', 'in progress', 'waits on the owner'), mk('REQ-003', 'not started'), mk('REQ-004', 'done', '', '2. B')];
  assert.deepEqual(counts(rs), { total: 4, done: 2, 'in progress': 1, 'not started': 1, noReason: 1, pct: 50 });
  assert.deepEqual(areas(rs), [{ area: '1. A', total: 3, done: 1 }, { area: '2. B', total: 1, done: 1 }]);
  assert.deepEqual(filter(rs, { status: 'done' }).map((r) => r.id), ['REQ-001', 'REQ-004']);
  assert.deepEqual(filter(rs, { noReason: true }).map((r) => r.id), ['REQ-003']);
  assert.deepEqual(filter(rs, { q: 'req-002' }).map((r) => r.id), ['REQ-002']);
});

// the board lists every requirement of docs/owner/requirements.json, and the committed data is built from it
test('progress board: the generated data lists every requirement in the owner file', () => {
  const src = JSON.parse(readFileSync(new URL('../../../../docs/owner/requirements.json', import.meta.url), 'utf8')) as Array<{ id: string; status: string }>;
  const board = JSON.parse(readFileSync(new URL('../../generated/requirements-board.json', import.meta.url), 'utf8')) as Req[];
  assert.deepEqual(board.map((r) => [r.id, r.status]), src.map((r) => [r.id, r.status]), 'run node web/scripts/requirements-board.mjs');
});
