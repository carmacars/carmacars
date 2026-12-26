// r34 (2026-11-08): an old email-link redirect (/account/bookings/:n/pickup back to the booking) hid the renter's own
// check-in page for months. A redirect (src/lib/moved-paths.ts, used by next.config.ts) must never point away from a page that exists.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { EMAIL_PATHS, movedPath } from './moved-paths.ts';

const root = join(import.meta.dirname, '..', '..');
const sources = EMAIL_PATHS.map(([source]) => source);

// a source like /account/bookings/:n/pickup maps to app/account/bookings/[number]/pickup/page.tsx (any dynamic segment)
function pageExists(source: string): boolean {
  const parts = source.split('/').filter(Boolean);
  if (parts.some((p) => p.includes('*') || p.includes('('))) return false;
  const walk = (dir: string, i: number): boolean => {
    if (i === parts.length) return existsSync(join(dir, 'page.tsx'));
    const p = parts[i]!;
    if (p.startsWith(':')) {
      for (const d of ['[number]', '[id]', '[n]', '[slug]', '[token]']) if (existsSync(join(dir, d)) && walk(join(dir, d), i + 1)) return true;
      return false;
    }
    return existsSync(join(dir, p)) && walk(join(dir, p), i + 1);
  };
  return walk(join(root, 'src', 'app'), 0);
}

test('the redirect list has entries', () => { assert.ok(sources.length > 10); });

test('no redirect hides a page that exists', () => {
  const hidden = sources.filter(pageExists);
  assert.deepEqual(hidden, [], `these redirects hide real pages: ${hidden.join(', ')}`);
});

// REQ-1364: in the app these alerts opened an empty screen: only the website knew where their page had moved
test('REQ-1364: every moved address of a portal ends on a page that exists', () => {
  const dead = EMAIL_PATHS.map(([s]) => s).filter((s) => /^\/(account|owner|admin|staff)\//.test(s)).filter((s) => {
    const to = movedPath(s.replace(':n', 'CC-10842').replace(':id', 'abc'));
    return !to || !pageExists(to.split(/[?#]/)[0]!.replace('CC-10842', ':n').replace('abc', ':id'));
  });
  assert.deepEqual(dead, []);
  assert.equal(movedPath('/account/bookings/CC-10842/agreement'), '/account/bookings/CC-10842/sign');
  assert.equal(movedPath('/account/bookings/CC-10842/pickup'), null);
});

test('REQ-1378: the jobs link of a staff calendar feed opens the field portal; one job keeps its own page', () => {
  assert.equal(movedPath('/staff/field/jobs'), '/staff/field');
  assert.equal(movedPath('/staff/field/jobs/1b2c'), null);
});
