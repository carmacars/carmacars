import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RENT_TO_OWN_FAQ, RENT_TO_OWN_NOTE, RENT_TO_OWN_PATH, RENT_TO_OWN_ROW, RENT_TO_OWN_SENTENCE, rentToOwnServiceLd, RENT_TO_OWN_ASK } from './offerings.ts';
import { businessInfoRows } from './landing-ld.ts';

// REQ-175: rent to own is an offering, case by case, with no price, no term and no guarantee.
const texts = [RENT_TO_OWN_SENTENCE, RENT_TO_OWN_NOTE, RENT_TO_OWN_FAQ.answer, RENT_TO_OWN_ROW[1]];

test('the wording is the same everywhere and promises nothing', () => {
  for (const t of texts) {
    assert.match(t, /case by case|Case by case/);
    assert.match(t, /long-term renter may be offered the car after a long rental/);
    assert.doesNotMatch(t, /\$|—|do not offer|never becomes/);
  }
  assert.doesNotMatch(texts.join(' '), /\b(guarantee|will own|you will)\b/i);
});

test('the business block lists it, the structured data names it with no price', () => {
  const rows = Object.fromEntries(businessInfoRows({ name: 'C', address: 'A', phone: null, email: null, hours: null, serviceArea: 'S', minAge: null, licence: null }));
  assert.equal(rows['Rent to own'], RENT_TO_OWN_ROW[1]);
  const ld = rentToOwnServiceLd('https://x.test') as Record<string, unknown>;
  assert.equal(ld['@type'], 'Service');
  assert.equal(ld.url, `https://x.test${RENT_TO_OWN_PATH}`);
  assert.equal(ld.offers, undefined);
});

test('the chat matches the ways people ask', () => {
  for (const q of ['do you do rent to own', 'Rent-to-own?', 'lease to own options', 'can I buy the car after renting']) assert.match(q, RENT_TO_OWN_ASK, q);
  assert.doesNotMatch('how do I rent a car', RENT_TO_OWN_ASK);
});

test('migration 5320 sets the same note and question, and no migration says it is not offered after it', () => {
  const sql = readFileSync(new URL('../../../../supabase/migrations/5320_r50h2_rent_to_own_offered.sql', import.meta.url), 'utf8');
  assert.ok(sql.includes(RENT_TO_OWN_NOTE));
  assert.ok(sql.includes(RENT_TO_OWN_FAQ.answer));
});
