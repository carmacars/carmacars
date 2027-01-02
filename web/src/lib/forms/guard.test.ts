import test from 'node:test';
import { searchHit } from '../search-words.ts';
import assert from 'node:assert/strict';
import { cleanLabel, enterKeyFor, fieldsNamedIn, humanName, problemLine, problemSig, problemToFocus, summaryTitle, validityMessage } from './guard.ts';

test('an empty required field says what to do for its kind', () => {
  assert.equal(validityMessage({ valueMissing: true }, { kind: 'text' }), 'Fill this in.');
  assert.equal(validityMessage({ valueMissing: true }, { kind: 'checkbox' }), 'Tick this box to continue.');
  assert.equal(validityMessage({ valueMissing: true }, { kind: 'select' }), 'Choose an option.');
  assert.equal(validityMessage({ valueMissing: true }, { kind: 'radio' }), 'Choose one.');
});

test('a wrong value says why', () => {
  assert.match(validityMessage({ typeMismatch: true }, { kind: 'email' }), /valid email/);
  assert.match(validityMessage({ tooShort: true }, { kind: 'text', minLength: 8 }), /at least 8/);
  assert.equal(validityMessage({ rangeUnderflow: true }, { kind: 'number', min: '18' }), 'Enter 18 or more.');
  assert.equal(validityMessage({ rangeOverflow: true }, { kind: 'number', max: '99' }), 'Enter 99 or less.');
  assert.equal(validityMessage({ patternMismatch: true }, { kind: 'text', title: 'Six digits.' }), 'Check the format: Six digits.');
  assert.equal(validityMessage({ customError: true }, { kind: 'text', message: 'Too old' }), 'Too old');
  assert.equal(validityMessage({}, { kind: 'text' }), 'Check this field.');
});

test('labels and names are read as words', () => {
  assert.equal(cleanLabel("  Driver's  licence number *"), "Driver's licence number");
  assert.equal(cleanLabel('Mobile number (optional)'), 'Mobile number');
  assert.equal(cleanLabel('Booking number optional'), 'Booking number');
  assert.equal(humanName('licence_number'), 'licence number');
  assert.equal(humanName('homeAddress'), 'home address');
  assert.equal(humanName('vehicles[0]-plate'), 'vehicles plate');
});

test('a server message names the field whose label it contains', () => {
  const fields = [{ id: 'a', label: "Driver's licence number", name: 'licence_number' }, { id: 'b', label: 'Home address', name: 'home_address' }, { id: 'c', label: 'Address' }, { id: 'd', label: 'Age' }];
  assert.deepEqual(fieldsNamedIn('Driver’s licence number is required.', fields), ['a']);
  assert.deepEqual(fieldsNamedIn('Write your licence number as it is on the card', fields), ['a']);
  // the longer label wins over the shorter one inside it
  assert.deepEqual(fieldsNamedIn('Home address is missing', fields), ['b']);
  assert.deepEqual(fieldsNamedIn('Address is missing', fields), ['c']);
  // a label under four letters never matches; nothing named means no field
  assert.deepEqual(fieldsNamedIn('Age must be 18 or more', fields), []);
  assert.deepEqual(fieldsNamedIn('Something went wrong, try again', fields), []);
  // whole words only
  assert.deepEqual(fieldsNamedIn('The addresses differ', [{ id: 'c', label: 'Address' }]), []);
});

test('the summary words', () => {
  assert.equal(summaryTitle(1), 'Fix 1 thing to continue');
  assert.equal(summaryTitle(3), 'Fix these 3 things to continue');
  assert.equal(problemLine({ id: 'x', label: 'Email', message: 'Fill this in.' }), 'Email: Fill this in.');
  assert.equal(problemLine({ id: 'x', label: '', message: 'Fill this in.' }), 'Fill this in.');
  assert.notEqual(problemSig([{ id: 'x', label: 'A', message: 'm' }]), problemSig([{ id: 'x', label: 'A', message: 'n' }]));
});

test('REQ-599: the phone keyboard shows Next before the last typed field and Done on it; other fields keep their own key', () => {
  assert.equal(enterKeyFor('email', 0, 2), 'next');
  assert.equal(enterKeyFor('password', 1, 2), 'done');
  assert.equal(enterKeyFor('text', 0, 1), 'done');
  assert.equal(enterKeyFor('search', 0, 3), null);
  assert.equal(enterKeyFor('checkbox', 0, 3), null);
});

test('a problem takes the focus after an attempt, and never while the person is typing', () => {
  const name = { id: 'name', stale: false }, phone = { id: 'phone', stale: false };
  assert.equal(problemToFocus([name, phone], [name, phone], { focusPending: true, editing: false }), name);
  assert.equal(problemToFocus([name, phone], [phone], { focusPending: false, editing: false }), phone);
  assert.equal(problemToFocus([phone], [phone], { focusPending: false, editing: true }), undefined);
  assert.equal(problemToFocus([phone], [phone], { focusPending: true, editing: true }), undefined);
});

test('REQ-1450: a drop-down search finds every word, any order, with or without accents and dashes', () => {
  assert.ok(searchHit('2019 Honda Civic · CC-7F3A', 'civic 2019'));
  assert.ok(searchHit('Montréal', 'montreal'));
  assert.ok(searchHit('CC-7F3A', 'cc7f'));
  assert.ok(!searchHit('Honda Civic', 'civic toyota'));
});

test('REQ-1450: a tap on a long drop-down or on its name opens the searchable list, not the phone picker', async () => {
  class El { is = ''; label: { control: unknown } | null = null; multiple = false; size = 0; disabled = false; options = { length: 0 };
    closest(q: string) { return q === 'label' ? this.label : q.split(',').includes(this.is) ? this : null; } }
  class Sel extends El { override is = 'select'; }
  const el = (is: string, control?: unknown) => Object.assign(new El(), { is, label: control ? { control } : null });
  const sel = (length: number) => Object.assign(new Sel(), { options: { length } });
  Object.assign(globalThis, { Element: El, HTMLSelectElement: Sel });
  const { listFor } = await import('../../components/searchable-select.ts');
  const long = sel(40); const short = sel(4);
  const on = (el: unknown) => listFor(el as EventTarget);
  assert.equal(on(long), long);
  assert.equal(on(el('span', long)), long);
  assert.equal(on(el('button', long)), null);
  assert.equal(on(el('span', short)), null);
  assert.equal(on(el('span')), null);
});
