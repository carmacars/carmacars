import { test } from 'node:test';
import assert from 'node:assert/strict';
import { targetFor } from '../links.ts';
import { tabsFor } from '../roles.ts';
import { qrSvg } from './qr.ts';
import { portalsFor } from './shared-auth.ts';
import type { Roles } from '../../shared.ts';

const H = 'https://carmacars.ca';
const T = 'a'.repeat(64);
const screen = (u: string) => { const t = targetFor(u); return t?.kind === 'screen' ? t.href : t?.kind ?? null; };

test('email links open the app: a password or confirmation link signs in natively; any other kind stays with the site', () => {
  assert.equal(screen(`${H}/auth/callback?token_hash=abcdefghij12&type=recovery&next=/update-password`), '/auth/callback?token_hash=abcdefghij12&type=recovery');
  assert.equal(screen(`${H}/auth/callback?token_hash=abcdefghij12&type=signup`), '/auth/callback?token_hash=abcdefghij12&type=signup');
  assert.equal(screen(`${H}/auth/callback?token_hash=abcdefghij12&type=email_change`), 'web');
  assert.equal(screen(`${H}/auth/callback?code=xyz`), 'web');
  assert.equal(screen(`${H}/update-password?token=abcdefghij12`), '/auth/update-password?token=abcdefghij12');
  assert.equal(screen(`${H}/link-expired?kind=invite`), '/auth/link-expired?kind=invite');
  assert.equal(screen(`${H}/sign-in?locked=inactivity&next=/staff`), '/sign-in?locked=inactivity');
});

test('the entry pages and a candidate\'s links are screens; only their own tokens pass', () => {
  assert.equal(screen(`${H}/create-account?method=phone`), '/auth/create-account?method=phone');
  assert.equal(screen(`${H}/two-step/setup`), '/auth/two-step-setup');
  assert.equal(screen(`${H}/choose-portal?password=1`), '/auth/choose-portal?password=1');
  assert.equal(screen(`${H}/alerts/call?to=%2B16475551234`), '/auth/alert-call?to=%2B16475551234');
  assert.equal(screen(`${H}/alerts/call?to=javascript:x`), '/auth/alert-call');
  assert.equal(screen(`${H}/careers/book/${T}`), `/careers/book/${T}`);
  assert.equal(screen(`${H}/careers/book/${T}/confirm?seq=3`), `/careers/book/${T}/confirm?seq=3`);
  assert.equal(screen(`${H}/careers/book/short`), 'web');
  assert.equal(screen(`${H}/call/i/${T}`), `/careers/call/${T}`);
  assert.equal(screen(`${H}/careers/sales-yes/abcdefghij123456`), '/careers/sales-yes/abcdefghij123456');
  // REQ-1306: the customer tablet is its own screen (it was the cars list, with every tab around it)
  assert.equal(screen(`${H}/kiosk`), '/kiosk');
  assert.equal(screen(`${H}/oauth/authorize?client_id=x`), 'web');
});

const roles = (o: Partial<Roles> = {}): Roles => ({ admin: false, va: null, field: false, owner: false, renter: false, investor: false, staff: false, two_step_required: false, name: null, ...o });

test('Choose a portal: the portals as the site lists them, and the chosen one alone sets the tabs', () => {
  const r = roles({ admin: true, owner: true, renter: true });
  assert.deepEqual(portalsFor(r).map((p) => p.key), ['admin', 'owner']);
  assert.deepEqual(tabsFor(r, 'owner'), ['owner', 'ocars', 'inbox', 'rewards', 'profile']);
  assert.deepEqual(tabsFor(r, null), tabsFor(r));
  // a portal the account does not hold changes nothing
  assert.deepEqual(tabsFor(roles({ renter: true }), 'admin'), tabsFor(roles({ renter: true })));
});

test('the authenticator QR code: only an SVG data URL is drawn', () => {
  assert.equal(qrSvg('data:image/svg+xml;utf-8,<svg viewBox="0 0 1 1"></svg>'), '<svg viewBox="0 0 1 1"></svg>');
  assert.equal(qrSvg(`data:image/svg+xml;base64,${btoa('<svg></svg>')}`), '<svg></svg>');
  assert.equal(qrSvg('data:text/html,<script></script>'), null);
  assert.equal(qrSvg('data:image/svg+xml;utf-8,<script>x</script>'), null);
});
