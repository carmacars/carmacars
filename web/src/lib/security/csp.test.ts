import { test } from 'node:test';
import assert from 'node:assert/strict';
import { callPage, cspHeader, securityHeaders, voicePage } from './csp.ts';

// REQ-741: Airwallex.js (static.airwallex.com) runs its Drop-in (card, Apple Pay, Google Pay) in frames from
// checkout.airwallex.com. REQ-689: Stripe and Helcim are off every live payment path, so the browser may not load them.
test('the policy lets the Airwallex Drop-in load, and no longer Stripe or Helcim', () => {
  const p = Object.fromEntries(cspHeader('n').split('; ').map((d) => { const [k, ...v] = d.split(' '); return [k!, v]; }));
  for (const k of ['script-src', 'frame-src', 'connect-src']) {
    for (const o of ['https://static.airwallex.com', 'https://checkout.airwallex.com']) assert.ok(p[k]!.includes(o), `${k} ${o}`);
  }
  assert.doesNotMatch(cspHeader('n'), /stripe\.com|helcim|link\.com/);
  assert.ok(!cspHeader('n').includes('api.airwallex.com'));
  // 5680 (REQ-676): the Live map's street tiles
  assert.ok(p['connect-src']!.includes('https://tiles.openfreemap.org'));
});

test('wallets (Apple Pay, Google Pay) may run in the Airwallex frame only', () => {
  assert.match(securityHeaders()['Permissions-Policy']!, /payment=\(self "https:\/\/checkout\.airwallex\.com"\)/);
});

test('r50 (5010): the media server is allowed on the call pages only', async () => {
  const { mediaOrigins } = await import('./csp.ts');
  assert.deepEqual(mediaOrigins('wss://meet.carmacars.ca'), ['wss://meet.carmacars.ca', 'https://meet.carmacars.ca']);
  assert.deepEqual(mediaOrigins('ws://insecure.example'), []);
  assert.deepEqual(mediaOrigins(undefined), []);
  assert.equal(callPage('/staff/townhall/live'), true);
  assert.equal(callPage('/call/i/abc'), true);
  assert.equal(callPage('/meet/' + 'a'.repeat(64)), true);
  assert.equal(callPage('/meetings'), false);
  assert.equal(callPage('/cars/sonata'), false);
  assert.match(cspHeader('n', { calls: mediaOrigins('wss://meet.carmacars.ca') }), /connect-src [^;]*wss:\/\/meet\.carmacars\.ca/);
  assert.doesNotMatch(cspHeader('n', {}), /meet\.carmacars\.ca/);
});

test('5521: the Twilio Voice SDK may post its call reports to the region gateway (BR-446)', () => {
  assert.match(cspHeader('n', { voice: true }), /connect-src [^;]*https:\/\/eventgw\.us1\.twilio\.com/);
  // REQ-1172: the portal opens from the sign-in page without a new document, so that page's policy allows the calls too
  for (const p of ['/sign-in', '/staff', '/admin/calls']) assert.ok(voicePage(p) && callPage(p), p);
  for (const p of ['/', '/sign-in-help', '/account', '/cars/sonata']) assert.ok(!voicePage(p), p);
});

// [person 17], Dec 12: the owner's government form is a filled PDF shown in an iframe from a blob: link. frame-src had no
// blob:, so Chrome showed "This content is blocked". Blob links are made in the page itself, never from another site.
test('the policy lets the page show its own blob: PDF in a frame', () => {
  const p = Object.fromEntries(cspHeader('n').split('; ').map((d) => { const [k, ...v] = d.split(' '); return [k!, v]; }));
  assert.ok(p['frame-src']!.includes('blob:'));
});

test('Dec 22 2026: Airwallex.js may log, run its device risk check and load the Apple Pay script', () => {
  const p = Object.fromEntries(cspHeader('n').split('; ').map((d) => { const [k, ...v] = d.split(' '); return [k!, v]; }));
  for (const o of ['https://o11y.airwallex.com', 'https://bluewhale.airwallex.com']) assert.ok(p['connect-src']!.includes(o), o);
  assert.ok(p['script-src']!.includes('https://applepay.cdn-apple.com'));
});
