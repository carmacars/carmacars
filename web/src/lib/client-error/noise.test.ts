// The crash listener's filter (r40).
//   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NOISE, foreignError, hydrationHints, hydrationKind, HYDRATION } from './noise.ts';
import { hydrated } from '../../portable/motion/hydrated.ts';

const O = 'https://example.test';
test('foreignError: extension and injected scripts are left out, our own crashes are kept', () => {
  assert.equal(foreignError(O, 'chrome-extension://abc/content.js', ''), true);
  assert.equal(foreignError(O, `${O}/_next/static/chunks/app.js`, ''), false);
  assert.equal(foreignError(O, '', "TypeError: Cannot read properties of undefined (reading 'toLowerCase')\n    at e (chrome-extension://abc/inject.js:1:200)"), true);
  assert.equal(foreignError(O, '', `TypeError: x\n    at f (${O}/_next/static/chunks/12.js:1:99)`), false);
  assert.equal(foreignError(O, '', 'TypeError: no frames'), false);
  assert.equal(foreignError(O, null, undefined), false);
});
test('NOISE: chunk and abort errors are not crashes', () => {
  assert.ok(NOISE.test('ChunkLoadError: Loading chunk 12 failed'));
  assert.ok(!NOISE.test("Cannot read properties of undefined (reading 'toLowerCase')"));
});
test('hydrationHints (REQ-1059): names what changed the page before React, no text', () => {
  const owned = { tagName: 'DIV', id: 'main', __reactFiber$x: 1 };
  const doc = { documentElement: { getAttributeNames: () => ['lang', 'class'] },
    body: { getAttributeNames: () => ['data-gr-ext-installed'], children: [owned, { tagName: 'GRAMMARLY-DESKTOP-INTEGRATION' }, { tagName: 'SCRIPT' }] },
    querySelectorAll: (sel: string) => ({ length: sel === 'font' ? 0 : 2 }) };
  assert.equal(hydrationHints(doc), 'hints html[lang class] body[data-gr-ext-installed] foreign[grammarly-desktop-integration] font=0 tel=2');
  assert.ok(HYDRATION.test('Minified React error #418; visit https://react.dev/errors/418?args[]=HTML'));
  assert.ok(!HYDRATION.test('error #4180'));
  assert.equal(hydrationKind('Minified React error #418; visit https://react.dev/errors/418?args[]=text&args[]='), 'kind=text');
  assert.equal(hydrationKind('#418'), 'kind=unknown');
});
test('hydrated (REQ-542): an element of a part still hydrating is not changed, its React fiber being there is not enough (#418)', () => {
  const root = { alternate: {}, return: null, flags: 0 };
  const part = { alternate: null, return: root, flags: 4096 }; // Hydrating: the part waits for one of its scripts
  const el = { __reactFiber$x: { alternate: null, return: part, flags: 0 } } as unknown as Element;
  assert.equal(hydrated(el), false);
  part.flags = 0; // committed
  assert.equal(hydrated(el), true);
  assert.equal(hydrated({} as Element), false);
  // the rule is React's own (getNearestMountedFiber): look at hydrated.ts again when a new React changes it
  const react = readFileSync(new URL('../../../node_modules/next/dist/compiled/react-dom/cjs/react-dom-client.production.js', import.meta.url), 'utf8');
  assert.match(react, /nextNode && !nextNode\.alternate;[\s\S]{0,120}node\.flags & 4098/);
});

test('REQ-1059: a thrown value that is not an Error is described, not "Unknown error"', async () => {
  const { describeThrown } = await import('./noise.ts');
  class Event { type = 'error'; target = { tagName: 'SCRIPT', src: 'https://example.com/sdk.js?key=secret' }; }
  assert.equal(describeThrown(new Event()), 'Non-error thrown: Event type=error target=script https://example.com/sdk.js');
  assert.equal(describeThrown({ code: 4, status: 'failed' }), 'Non-error thrown: Object code=4 status=failed');
  assert.equal(describeThrown({ a: 1, b: 2 }), 'Non-error thrown: Object keys=a,b');
  assert.equal(describeThrown(undefined), 'Non-error thrown: undefined');
  assert.equal(describeThrown('plain text'), 'plain text');
  assert.equal(describeThrown(42), 'Non-error thrown: number 42');
  // an error made in another window (an iframe, an extension's script) keeps its name and stack, so whose it is can be told
  const { asError, foreignError } = await import('./noise.ts');
  const other = (await import('node:vm')).runInNewContext("const e = new TypeError('not allowed'); e.stack = 'fill@webkit-masked-url://hidden/:2:1234'; e") as unknown;
  assert.equal(other instanceof Error, false);
  assert.equal(asError(other)?.message, 'not allowed');
  assert.equal(foreignError('https://carmacars.ca', null, asError(other)?.stack), true);
  assert.equal(asError({ code: 4 }), null);
  const listener = (await import('node:fs')).readFileSync(new URL('./Listener.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(listener, /instanceof Error/);
  const src = (await import('node:fs')).readFileSync(new URL('./report.ts', import.meta.url), 'utf8');
  assert.match(src, /describeThrown\(e\)/);
  assert.doesNotMatch(src, /'Unknown error'/);
});
