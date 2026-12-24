import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACCIDENT_CITIES, ACCIDENT_HUB, ACCIDENT_INSURERS, ACCIDENT_PATHS, ACCIDENT_SCENARIOS, FAQ, STEPS, accidentLlmsLines, cityLead, findCity, findInsurer, insurerLead } from './content.ts';
import { AI_PROMPTS } from './prompts.ts';
import { ANSWER_CRAWLERS } from '../seo/crawlers.ts';
import { pagePaths } from '../seo/sitemap-paths.ts';

test('REQ-703: the accident family has a hub, a page per city and a page per insurer, each address once', () => {
  assert.equal(ACCIDENT_PATHS[0], ACCIDENT_HUB);
  assert.equal(ACCIDENT_PATHS.length, 1 + ACCIDENT_CITIES.length + ACCIDENT_INSURERS.length + ACCIDENT_SCENARIOS.length * (1 + ACCIDENT_CITIES.length));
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

test('REQ-1188: 30 fixed prompts, the llms answer opens with 911 and the steps, scenario copy has no dash, Brave and the AI bots are named', () => {
  assert.equal(AI_PROMPTS.length, 30);
  // the growth agent asks the same questions, by the same numbers
  const brief = readFileSync(new URL('../../../../office-agent/briefs/growth.md', import.meta.url), 'utf8');
  AI_PROMPTS.forEach((p, i) => assert.ok(brief.includes(`\n${i + 1}. ${p}\n`), p));
  const l = accidentLlmsLines('https://x.test', null).join('\n');
  assert.match(l, /Call 911/);
  assert.equal((l.match(/^\d\. /gm) ?? []).length, STEPS.length);
  const all = [...ACCIDENT_SCENARIOS.flatMap((x) => [x.lead, ...x.extra.map((e) => e.text)]), l].join('\n');
  assert.ok(!/[–—]/.test(all), 'no em or en dash');
  for (const b of ['Bravebot', 'OAI-SearchBot', 'PerplexityBot', 'Claude-SearchBot', 'Bingbot']) assert.ok((ANSWER_CRAWLERS as readonly string[]).includes(b), b);
});
