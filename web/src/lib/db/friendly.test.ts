import { test } from 'node:test';
import assert from 'node:assert/strict';
import { friendlyDbError, friendlyText, isRawDbError, maskPersonal } from './friendly.ts';
import { readFileSync } from 'node:fs';
import { publicChanged, sharedRead } from './shared-read.ts';

test('the database\'s own refusals pass through as written', () => {
  for (const e of [
    { message: 'Do not release the car: the Tracker is not in place and reporting', code: '23514' },
    { message: 'Enter the e-Transfer reference number', code: '22023' },
    { message: 'Only field staff may do this', code: '42501' },
    { message: 'Booking CC-10001 not found', code: 'P0001' }
  ]) {
    assert.equal(isRawDbError(e), false, e.message);
    assert.equal(friendlyDbError(e), e);
  }
});

test('raw PostgreSQL errors are recognised', () => {
  for (const e of [
    { message: 'new row for relation "bookings" violates check constraint "bookings_bill_to_insurer"', code: '23514' },
    { message: 'duplicate key value violates unique constraint "x_key"', code: '23505' },
    { message: 'invalid input syntax for type uuid: "abc"', code: '22P02' },
    { message: 'column "foo" of relation "bar" does not exist', code: '42703' },
    { message: 'canceling statement due to statement timeout', code: '57014' },
    { message: 'null value in column "amount_cents" of relation "payments" violates not-null constraint', code: '23502' },
    { message: 'record "u" has no field "kind"', code: '42703' }
  ]) assert.equal(isRawDbError(e), true, e.message);
});

test('each kind reads as a plain sentence with the reference', () => {
  assert.match(friendlyText({ message: 'duplicate key value violates unique constraint "x"', code: '23505' }, 'E-ABC123'), /^Nothing was saved: .*Refresh the page and check.*E-ABC123/);
  // REQ-248 (Nov 17): never "That is already recorded", which read as done while the deposit showed Not collected
  assert.doesNotMatch(friendlyText({ message: 'duplicate key value violates unique constraint "x"', code: '23505' }, 'E-1'), /already recorded/);
  assert.match(friendlyText({ message: 'insert or update on table "x" violates foreign key constraint "y"', code: '23503' }, 'E-1'), /no longer exists/);
  assert.match(friendlyText({ message: 'new row for relation "x" violates check constraint "y"', code: '23514' }, 'E-1'), /missing or not allowed/);
  assert.match(friendlyText({ message: 'canceling statement due to statement timeout', code: '57014' }, 'E-1'), /busy/);
  const out = friendlyDbError({ message: 'new row for relation "bookings" violates check constraint "bookings_bill_to_insurer"', code: '23514' }, { call: 'field_do' });
  assert.ok(out instanceof Error);
  assert.doesNotMatch(out.message, /constraint|relation|bookings_/);
  assert.match(out.message, /reference E-[0-9A-Z]{6}/);
});

test('the log masks email addresses and phone numbers', () => {
  assert.equal(maskPersonal('Key (email)=(riley.renter@example.test) already exists'), 'Key (email)=([email]) already exists');
  assert.equal(maskPersonal('mobile +1 (647) 555-0123 taken'), 'mobile [number] taken');
});

test('a constraint a person can act on is named in words (0148)', () => {
  assert.match(friendlyText({ message: 'new row for relation "bookings" violates check constraint "bookings_bill_to_insurer"', code: '23514' }, 'E-1'), /pick the insurer.*E-1/);
  assert.match(friendlyText({ message: 'duplicate key value violates unique constraint "renters_email_key"', code: '23505' }, 'E-2'), /find them by email/);
});

test('r27b: a gateway timeout reads as a sentence that says to check first', () => {
  const e = { message: 'The database server did not answer in time (HTTP 504). Try again in a moment.' };
  assert.ok(isRawDbError(e));
  assert.match(friendlyText(e, 'E-1'), /too slow to answer.*refresh the page to check/);
});

// REQ-939: /list-your-car read the earnings calculator from the database on every render (first byte 1.2 s on mobile).
// It is the same for every visitor, so it is a shared read kept an hour (the page's own revalidate).
const src = readFileSync(new URL('./repo.ts', import.meta.url), 'utf8');
const set = src.slice(src.indexOf('const SHARED_READS'), src.indexOf(']);', src.indexOf('const SHARED_READS')));

test('REQ-939, REQ-318: the owner calculator and the car list of /book are shared reads, kept an hour and a minute', () => {
  assert.match(set, /'booking_cars'/);
  assert.match(src, /booking_cars: 60_000/);
  assert.match(set, /'owner_calc_data'/);
  assert.match(src, /owner_calc_data: 3600_000/);
});

// REQ-1059 (Dec 14): a scraper's 400 vehicle pages a minute each priced every car straight from the browser
// (search_available) and the pages' own reads failed busy. The vehicle page's availability is the shared read only.
test('REQ-1059: vehicle page availability reads the shared copy, never the database from the browser', () => {
  const av = readFileSync(new URL('../../features/vehicles/Availability.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(av, /browserRpc|supabaseBrowser/);
  assert.match(av, /\/api\/availability\?p=/);
  assert.match(set, /'search_available'/);
  assert.match(src, /search_available: 60_000/);
});

test('REQ-318: after a public change a shared read is read again before it answers; one begun before the change is not kept', async () => {
  let v = 'old'; let release = () => {};
  const read = (k: string) => sharedRead(k, async () => v);
  assert.equal(await read('site_settings_public:{}'), 'old');
  v = 'new';
  assert.equal(await read('site_settings_public:{}'), 'old', 'kept while nothing changed');
  publicChanged();
  assert.equal(await read('site_settings_public:{}'), 'new');
  const slow = sharedRead('fleet:{}', () => new Promise((r) => { release = () => r('before'); }));
  publicChanged();
  assert.equal(await sharedRead('fleet:{}', async () => 'after'), 'after');
  release(); await slow;
  assert.equal(await sharedRead('fleet:{}', async () => 'again'), 'after');
  publicChanged();
  assert.equal(await sharedRead('fleet:{}', async () => { throw new Error('busy'); }), 'after', 'the last good value while the database fails');
});
