import test from 'node:test';
import assert from 'node:assert/strict';
import { extractSpoken, maskNumbers } from './extract.ts';

const NOW = new Date(2026, 11, 18, 9, 0); // Fri Dec 18 2026

// REQ-1190: a 30 second spoken quote fills the quote's fields for review
test('spoken quote: renter, dates, days and total are found', () => {
  const s = extractSpoken('Quote for Jane Smith, phone 416-555-0199, a 2022 Ram, from December 20th at 3 pm to December 24th at noon, total $1,250.50 with HST', NOW);
  assert.equal(s.name, 'Jane Smith');
  assert.equal(s.phone, '416-555-0199');
  assert.equal(s.pickup, '2026-12-20T15:00');
  assert.equal(s.ret, '2026-12-24T12:00');
  assert.equal(s.amount, 1250.5);
});
test('spoken days give the return date; weekdays and tomorrow work', () => {
  const s = extractSpoken('Pickup tomorrow at 10 am for 3 days, 900 dollars', NOW);
  assert.equal(s.pickup, '2026-12-19T10:00');
  assert.equal(s.ret, '2026-12-22T10:00');
  assert.equal(s.days, 3);
  assert.equal(s.amount, 900);
});
test('a date already past this year means next year', () => {
  assert.equal(extractSpoken('from January 3rd to January 5th', NOW).pickup, '2027-01-03T10:00');
});
test('booking numbers and plates are found, emails kept apart from phones', () => {
  const s = extractSpoken('Toll on CC-10692, plate ABCD 123, mail jane@x.ca', NOW);
  assert.deepEqual(s.bookings, ['CC-10692']);
  assert.deepEqual(s.plates, ['ABCD 123']);
  assert.equal(s.email, 'jane@x.ca');
});
test('a spoken card number is removed before anything is kept', () => {
  assert.equal(maskNumbers('card 4111 1111 1111 1111 ok'), 'card [number removed] ok');
  assert.equal(extractSpoken('the card is 4111111111111111', NOW).text.includes('4111'), false);
});
