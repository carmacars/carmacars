import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ASK_REOPEN_DONE, PICKUP_PASSED, askPickupError, closedOffer, expiredWords, offerLapsed, pickupPassed } from './pickup-passed.ts';

test('0569: a pickup at or before now has passed; a future, empty or unreadable one has not', () => {
  const now = Date.parse('2026-11-06T20:00:00Z');
  assert.equal(pickupPassed('2026-11-06T19:59:00Z', now), true);
  assert.equal(pickupPassed('2026-11-06T20:00:00Z', now), true);
  assert.equal(pickupPassed('2026-11-06T22:00:00Z', now), false);
  assert.equal(pickupPassed('', now), false);
  assert.equal(pickupPassed(null, now), false);
  assert.equal(pickupPassed('not a date', now), false);
  assert.equal(PICKUP_PASSED, 'Pickup time has passed: update it');
});

test('0569: the renter\'s ask: no pickup is fine, a future one is fine, a past or unreadable one is refused', () => {
  const now = Date.parse('2026-11-06T20:00:00Z');
  assert.equal(askPickupError(null, now), null);
  assert.equal(askPickupError('2026-11-08T15:00:00Z', now), null);
  assert.match(askPickupError('2026-11-06T10:00:00Z', now) ?? '', /future/);
  assert.match(askPickupError('soon', now) ?? '', /future/);
  assert.match(ASK_REOPEN_DONE, /asked the team to reopen it/);
});

test('REQ-1297: a pickup typed in a date box is read as Toronto time', () => {
  // 10:00 in Toronto on this winter day is 15:00 UTC
  assert.equal(pickupPassed('2026-12-02T10:00', Date.parse('2026-12-02T14:59:00Z')), false);
  assert.equal(pickupPassed('2026-12-02T10:00', Date.parse('2026-12-02T15:00:00Z')), true);
});

test('REQ-1313: a pickup already past needs a new time; an expired request never blames the renter for an offer never sent', () => {
  assert.equal(askPickupError('', Date.now()), null);
  assert.equal(askPickupError('', Date.now(), true), 'Choose a new pickup time.');
  assert.equal(askPickupError('2020-01-01T10:00', Date.now(), true), 'Choose a pickup time in the future.');
  assert.match(expiredWords(true).text, /not approved in time/);
  assert.doesNotMatch(expiredWords(false).text, /approved/);
  assert.match(expiredWords(false).title, /request/);
});

test('REQ-1313: a closed offer says what happened: declined, a change asked for, taken, expired, never sent', () => {
  const t = (status: string, ...offers: string[]) => closedOffer({ status, offers: offers.map((x) => ({ status: x })) }).title;
  assert.equal(t('declined', 'declined'), 'You declined this offer');
  assert.equal(t('requested', 'change_requested'), 'We have your change request');
  assert.equal(t('requested', 'expired', 'withdrawn'), 'This offer was withdrawn');
  assert.equal(t('expired', 'expired'), 'This offer has expired');
  assert.equal(t('expired'), 'Your request has expired');
  assert.equal(t('requested'), 'No offer to review');
});

test('REQ-1313: an offer past its time has ended for the renter before the job closes it', () => {
  const now = Date.parse('2026-12-24T12:00:00Z');
  assert.equal(offerLapsed({ status: 'offered', offer_expires_at: '2026-12-24T11:59:00Z' }, now), true);
  assert.equal(offerLapsed({ status: 'offered', offer_expires_at: '2026-12-24T12:01:00Z' }, now), false);
  assert.equal(offerLapsed({ status: 'pending_payment', offer_expires_at: '2026-12-24T11:59:00Z' }, now), false);
});
