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
  assert.ok(p['frame-src']!.includes('https://applepay.cdn-apple.com'), 'REQ-1499: Apple Pay on Chrome shows its code in a frame');
});

// REQ-1408: the daily check of the payment pages: what we release passes, anything else is named
test('a payment page passes as released, and any other script or a changed header is found', async () => {
  const { checkPaymentPage, FIXED_INLINE, fixedPart } = await import('./payment-page.ts');
  const { CHUNK_GUARD_SCRIPT } = await import('../chunk-guard.ts');
  const head = (extra: Record<string, string> = {}) => new Headers({ ...securityHeaders(), 'Content-Security-Policy': cspHeader('abc=', { turnstile: true, connectOrigins: ['https://db.example.test'] }), ...extra });
  const page = (body: string, headers = head()) => checkPaymentPage({ path: '/pay/check', headers, html: `<html><head><script nonce="abc=" id="chunk-guard">${CHUNK_GUARD_SCRIPT}</script></head><body>${body}</body></html>` }, ['https://db.example.test']);
  const good = await page('<svg viewBox="0 0 1 1"><path d="M0 0"/></svg><script nonce="abc=" src="/_next/static/chunks/a1.js" async=""></script><script type="application/ld+json">{"a":1}</script>'
    + '<script nonce="abc=">self.__next_f.push([1,"x static/chunks/b2.js"])</script><script nonce="abc=">$RC("B:0","S:0")</script>');
  assert.deepEqual(good, { changed: [], files: ['/_next/static/chunks/a1.js', '/_next/static/chunks/b2.js'], scripts: 5 });
  for (const bad of ['<script src="https://evil.example.test/x.js"></script>', '<script/src=//evil.example.test></script>', '<script src=//evil.example.test></script>', '<script>steal()</script>',
    '<script>self.__next_f.push([1,"x"]);steal()</script>', '<script>$RC("B:0","S:0");steal()</script>', '<script type="text/javascript" type="application/json">steal()</script>', '<script src="/uploads/x.js"></script>', '<script>steal()',
    '<script>self.__next_f.push([1,"</script x><script nonce=abc= src=//evil.example.test/x.js>"])</script>', '<svg><script href="https://evil.example.test/x.js"></script></svg>', '<script>self.__next_f.push([1,"<!--<script>"])</script>',
    '<svg><script src="/_next/static/chunks/a1.js">steal()</script></svg>', '<script \u00a0type="application/json">steal()</script>', '<svg><g a="</svg>"><script>self.__next_f.push("&quot;);steal();//")</script></svg>']) {
    assert.ok((await page(bad)).changed.length > 0, bad);
  }
  assert.match((await page('', head({ 'Content-Security-Policy': "script-src *" }))).changed[0]!, /Content-Security-Policy header is not the one we send/);
  const none = head(); none.delete('x-frame-options');
  assert.match((await page('', none)).changed[0]!, /X-Frame-Options header is missing/);

  // the framework's fixed scripts, made again from the installed React: an upgrade that changes one fails here
  const { readFileSync } = await import('node:fs');
  const { createHash } = await import('node:crypto');
  const { runInNewContext } = await import('node:vm');
  const react = readFileSync(new URL('../../../node_modules/next/dist/compiled/react-dom/cjs/react-dom-server.node.production.js', import.meta.url), 'utf8');
  const texts = [...react.matchAll(/stringToPrecomputedChunk\(\s*('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*")\s*\)/g)].map((m) => String(runInNewContext(m[1]!)))
    .filter((t) => /^(\$R[SBX]=|requestAnimationFrame\()/.test(t)).map((t) => createHash('sha256').update(fixedPart(t.endsWith('("') ? `${t}a","b")` : t)).digest('hex'));
  assert.deepEqual([...new Set(texts)].sort(), Object.entries(FIXED_INLINE).filter(([, why]) => why.startsWith('React')).map(([k]) => k).sort());
});
