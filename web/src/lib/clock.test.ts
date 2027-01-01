import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
// @ts-expect-error a plain module without types
import { render } from '../../../emails/src/engine.mjs';
import { clockSecondsTo, clockTo, dayClockTo, stop, torontoAt, weekdayClockTo, weekdayDateTo, whenTo } from './clock.ts';

// r35: Toronto times written with our own words, so the server's page and the browser's first draw match (React 418).
test('a time of day in Toronto, the same words whatever the ICU', () => {
  // 20:05:09 UTC on Nov 8, 2026 is 3:05:09 p.m. in Toronto (EST, UTC-5)
  assert.equal(clockTo('2026-11-08T20:05:09Z'), '3:05 p.m.');
  assert.equal(clockSecondsTo('2026-11-08T20:05:09Z'), '3:05:09 p.m.');
  assert.equal(dayClockTo('2026-11-08T20:05:09Z'), 'Nov 8, 3:05 p.m.');
  assert.equal(weekdayClockTo('2026-11-08T20:05:09Z'), 'Sun 3:05 p.m.');
  assert.equal(weekdayDateTo('2026-11-08T20:05:09Z'), 'Sun Nov 8');
  // midnight and noon; summer time (EDT, UTC-4)
  assert.equal(clockTo('2026-11-09T05:00:00Z'), '12:00 a.m.');
  assert.equal(clockTo('2026-07-01T16:30:00Z'), '12:30 p.m.');
  assert.equal(clockTo(Date.UTC(2026, 6, 1, 4, 7)), '12:07 a.m.');
  assert.equal(torontoAt('2026-07-01T03:59:00Z')?.day, 30);
  assert.equal(clockTo('not a date'), '');
});

test('a sentence that ends in a time has one full stop, on the site and in the app (REQ-1529)', () => {
  assert.equal(`Return by ${stop(whenTo('2027-02-12T15:00:00Z'))}`, 'Return by Fri, Feb 12, 2027, 10:00 a.m.');
  assert.equal(stop('Feb 12'), 'Feb 12.');
  // an email whose reason was typed with its own full stop
  assert.equal(render('Why: {{r}}. Next', { r: 'Card declined.' }), 'Why: Card declined. Next');
  assert.equal(render('Why: {{r}}. Next', { r: 'Card declined' }), 'Why: Card declined. Next');
  // a time put straight before a full stop: {when(x)}. or ${clockTo(x)}. must be {stop(when(x))}
  const timed = String.raw`(?:\w*[wW]hen|at|time|hhmm|stamp|clock|dateTime|whenTo|\w*[cC]lockTo)\((?:[^()\n]|\([^()\n]*\))*(?<!, false)\)`;
  const bare = new RegExp(String.raw`(?:\{${timed}\}(?:<\/[a-zA-Z]+>)?|(?:\{| \? )${timed}(?:\}\`)? : (?:'(?:[^'\n]*[^'\n.!?])?'|"(?:[^"\n]*[^"\n.!?])?")\})\.(?=[\s\`<"')$]|$)`, 'm');
  const root = new URL('../../../', import.meta.url);
  const found = ['web/src', 'apps/carmacars-native/src', 'apps/carmacars-native/app'].flatMap((d) => readdirSync(new URL(d, root), { recursive: true }).map((f) => `${d}/${String(f)}`))
    .filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.')).filter((f) => bare.test(readFileSync(new URL(f, root), 'utf8')));
  assert.deepEqual(found, []);
});
