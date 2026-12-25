import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { errorReport, MAX_REPORTS } from './report-error.ts';

const at = { path: '/admin/bookings/1f0c2a3e-1111-4222-8333-444455556666?tab=money', version: '1.0.30', platform: 'ios' };
test('REQ-1281: an app error is reported once, with its version and no id or query from the address', () => {
  const sent = new Set<string>();
  const r = errorReport(new Error('x is not a function'), at, sent)!;
  assert.equal(r.message, 'App 1.0.30 ios: x is not a function');
  assert.equal(r.path, '/app/admin/bookings/:id');
  assert.equal(errorReport(new Error('x is not a function'), at, sent), null);
  for (let i = 0; i < 20; i++) errorReport(new Error(`e${i}`), at, sent);
  assert.equal(sent.size, MAX_REPORTS);
  assert.equal(errorReport(undefined, at, new Set())!.message, 'App 1.0.30 ios: Unknown error');
});
test('REQ-1281: every screen has a boundary, and no part of a page is called as a function (its hooks would be the page\'s)', () => {
  const root = readFileSync(fileURLToPath(import.meta.url.replace('src/logic/report-error.test.ts', 'app/_layout.tsx')), 'utf8');
  assert.match(root, /screenErrorBoundary: PageProblem/); assert.match(root, /PageProblem as ErrorBoundary/); assert.match(root, /^catchAll\(\);/m);
  const problem = readFileSync(fileURLToPath(import.meta.url.replace('logic/report-error.test.ts', 'ui/problem.tsx')), 'utf8');
  assert.match(problem, /!__DEV__ && REAL_PHONE\) void fetch/, 'a Simulator run raises no alert on the live site');
  const render = readFileSync(fileURLToPath(import.meta.url.replace('logic/report-error.test.ts', 'ui/screen/render.tsx')), 'utf8');
  assert.doesNotMatch(render, /\{(A|C)\((props|\{)/);
});
