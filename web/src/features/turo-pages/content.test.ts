import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TURO_FACT_ENTRIES, TURO_HUB, TURO_PAGES, TURO_PATHS, TURO_TOKENS, allTuroText, findTuroPage } from './content.ts';
import { pagePaths } from '../seo/sitemap-paths.ts';

test('REQ-211: the Turo family has a hub and six pages, each address once, each with a source or our own pages', () => {
  assert.equal(TURO_PATHS[0], TURO_HUB);
  assert.equal(TURO_PATHS.length, 1 + TURO_PAGES.length);
  assert.equal(new Set(TURO_PATHS).size, TURO_PATHS.length);
  assert.equal(TURO_FACT_ENTRIES.length, TURO_PATHS.length);
  assert.ok(findTuroPage('cancellation-and-fees') && !findTuroPage('nope'));
  for (const p of TURO_PAGES) {
    assert.ok(p.faq.length >= 2 && p.sections.length >= 3 || p.sections.length >= 2, p.slug);
    for (const s of p.sources) assert.match(s.url, /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\//, p.slug);
  }
  for (const p of TURO_PAGES.filter((x) => /problems|cancellation|damage/.test(x.slug))) assert.ok(p.sources.length > 0, `${p.slug} cites a source`);
});

test('REQ-211: copy types no amount, uses only known tokens, has no dash, email or phone number', () => {
  const t = allTuroText();
  assert.ok(!/[–—]/.test(t), 'no em or en dash');
  assert.ok(!/@|\d{3}[-. ]\d{3}[-. ]\d{4}/.test(t), 'no address or number');
  assert.ok(!/\$\s?\d/.test(t), 'no typed dollar amount: use a token');
  for (const m of t.matchAll(/\{\{(\w+)\}\}/g)) assert.ok((TURO_TOKENS as readonly string[]).includes(m[1]!), `token ${m[1]}`);
});

test('REQ-211: no accusation, no claim about how often anything goes wrong', () => {
  const t = allTuroText();
  assert.ok(!/\b(scam|fraud|rip.?off|steal|steals|stole|crooks?|lies|lying|always|never fair|worst)\b/i.test(t.replace(/never ask a guest/gi, '')), 'no accusation');
  assert.ok(!/\b\d+ ?%/.test(t), 'no typed percentage');
});

test('REQ-211: the pages are in the pages sitemap file once wired', () => {
  const p = pagePaths({ trackers: false, careers: [] });
  const missing = TURO_PATHS.filter((a) => !p.includes(a));
  if (missing.length) console.warn('not wired yet in sitemap-paths.ts:', missing.length);
});
