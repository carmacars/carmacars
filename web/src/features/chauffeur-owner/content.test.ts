import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHAUFFEUR_INTENTS, CHAUFFEUR_OWNER_FACTS, CHAUFFEUR_PATHS, FAMILY_CITIES, OWNER_INTENTS, OWNER_PATHS, chauffeurCityFaq, chauffeurCityLead, chauffeurCityTitle, ownerCityFaq, ownerCityLead, ownerCityTitle, resolve } from './content.ts';
import { ACCIDENT_PATHS } from '../accident-help/content.ts';

const all = [...CHAUFFEUR_PATHS, ...OWNER_PATHS];

test('REQ-701: each address once, a page per intent and per city, none in another family', () => {
  assert.equal(CHAUFFEUR_PATHS.length, CHAUFFEUR_INTENTS.length + FAMILY_CITIES.length);
  assert.equal(OWNER_PATHS.length, OWNER_INTENTS.length + FAMILY_CITIES.length);
  assert.equal(new Set(all).size, all.length);
  for (const p of all) { assert.match(p, /^\/(chauffeur|list-your-car)\/[a-z0-9-]+$/, p); assert.ok(!ACCIDENT_PATHS.includes(p)); assert.ok(!/\/(request|apply)$/.test(p), p); }
  assert.ok(resolve('chauffeur', 'in-toronto') && resolve('owner', 'in-mississauga') && resolve('chauffeur', 'airport-chauffeur'));
  assert.equal(resolve('chauffeur', 'in-paris'), null);
  assert.equal(resolve('owner', 'airport-chauffeur'), null);
});

test('REQ-701: copy uses only the tokens the live settings give, has no dash, no email, no number and no money', () => {
  const known = new Set(['brand', 'city', 'payoutDay', 'billDay', 'exitNotice', 'referralPct', 'ownerReply', 'chMin']);
  const texts = [...CHAUFFEUR_INTENTS, ...OWNER_INTENTS].flatMap((i) => [i.title, i.h1, i.kicker, i.lead, ...i.sections.flatMap((s) => [s.h, s.p]), ...i.faq.flatMap((f) => [f.question, f.answer])]);
  for (const c of FAMILY_CITIES) texts.push(chauffeurCityTitle(c.name), ownerCityTitle(c.name), chauffeurCityLead(c.name), ownerCityLead(c.name), ...[...chauffeurCityFaq(c.name), ...ownerCityFaq(c.name)].flatMap((f) => [f.question, f.answer]));
  const joined = texts.join('\n');
  for (const m of joined.matchAll(/\{\{(\w+)\}\}/g)) assert.ok(known.has(m[1]!), m[0]);
  assert.ok(!/[–—]/.test(joined), 'no em or en dash');
  assert.ok(!/@|\d{3}[-. ]\d{3}[-. ]\d{4}/.test(joined), 'no address or number in the copy');
  assert.ok(!/\$\s?\d/.test(joined), 'no price in the copy: money comes from the live helpers');
  assert.ok(!/\d+\s?%/.test(joined.replaceAll('100% of owner revenue', '')), 'no percentage in the copy except the 100% the owner page states');
});

test('REQ-701: every intent has a short answer, two sections and three questions; the fact list points at real pages', () => {
  for (const i of [...CHAUFFEUR_INTENTS, ...OWNER_INTENTS]) { assert.ok(i.lead.length > 60 && i.sections.length === 2 && i.faq.length === 3, i.slug); }
  for (const f of CHAUFFEUR_OWNER_FACTS) assert.ok(all.includes(f.path), f.path);
});
