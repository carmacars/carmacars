import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountTarget } from './links-account.ts';

const t = (full: string) => { const path = (full.split(/[?#]/)[0] ?? '/').replace(/\/+$/, '') || '/'; return accountTarget(path, full, ''); };

test('account pages open their screens', () => {
  assert.equal(t('/account/rewards'), '/account/rewards');
  assert.equal(t('/account/notifications'), '/account/notifications');
  assert.equal(t('/account/gift-cards?code=CCGC-AB12'), '/account/gift-cards?code=CCGC-AB12');
  assert.equal(t('/account/bookings'), null);
  assert.equal(t('/account/other'), null);
});

test('link pages open under /link with their token', () => {
  const u = '0f8fad5b-d9cb-469f-a165-70867728950e';
  assert.equal(t(`/pay/${u}`), `/link/pay/${u}`);
  assert.equal(t(`/pay/invoice/${u}`), `/link/invoice/${u}`);
  assert.equal(t(`/review/${u}?done=1`), `/link/review/${u}?done=1`);
  assert.equal(t(`/sign/owner/${'a'.repeat(64)}`), `/link/sign/owner/${'a'.repeat(64)}`);
  assert.equal(t(`/gift-cards/card/${'b'.repeat(64)}`), `/link/gift-card/${'b'.repeat(64)}`);
  assert.equal(t(`/unsubscribe?token=${u}`), `/link/unsubscribe/${u}`);
  assert.equal(t('/unsubscribe?token=nope'), null);
  assert.equal(t('/pay/a/b'), null);
});

test('a referral partner\'s own page opens under /link/partner with its id and key', () => {
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
  const key = 'c'.repeat(40);
  assert.equal(t(`/partners/portal/${id}/${key}`), `/link/partner/${id}/${key}`);
  assert.equal(t(`/partners/portal/${id}/${key}/`), `/link/partner/${id}/${key}`);
  assert.equal(t(`/partners/portal/${id}/short`), null);
  assert.equal(t(`/partners/portal/${id}`), null);
});
