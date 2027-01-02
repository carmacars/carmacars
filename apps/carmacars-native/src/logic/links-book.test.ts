import { test } from 'node:test';
import assert from 'node:assert/strict';
import { targetFor } from './links.ts';

// REQ-844: the cars list, car page, request form, sent page, saved cars and my request open as native screens with the
// website's link values (checked; anything else is dropped)
test('book links open the native screens', () => {
  assert.deepEqual(targetFor('https://carmacars.ca/cars?from=2026-12-10&to=2026-12-12&tf=09:30&x=1'), { kind: 'screen', href: '/cars?from=2026-12-10&to=2026-12-12&tf=09%3A30' });
  assert.deepEqual(targetFor('/cars/2021-vw-jetta?from=2026-12-10&to=bad'), { kind: 'screen', href: '/car/2021-vw-jetta?from=2026-12-10' });
  assert.deepEqual(targetFor('/book?car=2021-vw-jetta&how=instant&addons=baby_seat:2'), { kind: 'screen', href: '/book/2021-vw-jetta?how=instant&addons=baby_seat%3A2' });
  assert.deepEqual(targetFor('/book?type=economy_sedan&from=2027-02-01&to=2027-02-03'), { kind: 'screen', href: '/book?type=economy_sedan&from=2027-02-01&to=2027-02-03' });
  assert.deepEqual(targetFor('/book'), { kind: 'screen', href: '/book' });
  assert.deepEqual(targetFor('/book/sent/cc-1042'), { kind: 'screen', href: '/book/sent/CC-1042' });
  assert.deepEqual(targetFor('/saved'), { kind: 'screen', href: '/saved' });
  assert.deepEqual(targetFor('/my-request'), { kind: 'screen', href: '/my-request' });
});
