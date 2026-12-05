import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACCIDENT_CITIES, ACCIDENT_HUB, ACCIDENT_INSURERS, ACCIDENT_PATHS, FAQ, STEPS, cityLead, findCity, findInsurer, insurerLead } from './content.ts';
import { pagePaths } from '../seo/sitemap-paths.ts';

test('REQ-703: the accident family has a hub, a page per city and a page per insurer, each address once', () => {
  assert.equal(ACCIDENT_PATHS[0], ACCIDENT_HUB);
  assert.equal(ACCIDENT_PATHS.length, 1 + ACCIDENT_CITIES.length + ACCIDENT_INSURERS.length);
  assert.equal(new Set(ACCIDENT_PATHS).size, ACCIDENT_PATHS.length);
  assert.ok(findCity('toronto') && findInsurer('intact') && findInsurer('co-operators'));
  assert.equal(findCity('paris'), null);
});

test('REQ-703: the pages are in the pages sitemap file', () => {
  const p = pagePaths({ trackers: false, careers: [] });
  for (const a of ACCIDENT_PATHS) assert.ok(p.includes(a), a);
});

test('REQ-703: the rules are the Ontario ones and the copy has no dash, no email and no phone number', () => {
  const all = [...STEPS.map((s) => `${s.title} ${s.text}`), ...FAQ.map((f) => `${f.question} ${f.answer}`), cityLead('Toronto'), insurerLead('Intact')].join('\n');
  assert.match(all, /\$5,000/);
  assert.match(all, /seven days/);
  assert.match(all, /911/);
  assert.ok(!/[–—]/.test(all), 'no em or en dash');
  assert.ok(!/@|\d{3}[-. ]\d{3}[-. ]\d{4}/.test(all), 'no address or number in the copy');
  assert.match(STEPS[1]?.title ?? '', /Call CarmaCars first/);
});
