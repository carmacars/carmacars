// The crash listener's filter (r40).
//   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NOISE, cutOff, foreignError, hydrationDiff, oldPageReport, hydrationHints, hydrationKind, putByOthers, HYDRATION, type DiffNode } from './noise.ts';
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
  assert.ok(NOISE.test('Promise was rejected because the browsing context is going away')); // REQ-1405
  assert.ok(NOISE.test('Non-error thrown: Error name=Error message=Invalid call to runtime.sendMessage(). Tab not found.')); // a browser extension's own call
  assert.ok(!NOISE.test("Cannot read properties of undefined (reading 'toLowerCase')"));
});
test('hydrationHints (REQ-1059): names what changed the page before React, no text', () => {
  const owned = { tagName: 'DIV', id: 'main', __reactFiber$x: 1 };
  const doc = { documentElement: { getAttributeNames: () => ['lang', 'class'] },
    body: { getAttributeNames: () => ['data-gr-ext-installed'], children: [owned, { tagName: 'GRAMMARLY-DESKTOP-INTEGRATION' }, { tagName: 'SCRIPT' }] },
    querySelectorAll: (sel: string) => ({ length: sel === 'font' ? 0 : 2 }) };
  assert.equal(hydrationHints(doc), 'hints html[lang class] body[data-gr-ext-installed] foreign[grammarly-desktop-integration] font=0 tel=2');
  assert.ok(hydrationHints(doc, { tz: 'Asia/Manila', age: 4 }).endsWith(' tel=2 tz=Asia/Manila age=4s'));
  // REQ-542: what was in the page before React is gone from it by now: named from the watch, a translator's <font> counted as one
  assert.ok(hydrationHints(doc, { tz: 'UTC', age: 1, put: [{ tagName: 'DIV', id: 'ext' }, { tagName: 'FONT' }] }).endsWith(' font=1 tel=2 tz=UTC age=1s put[div#ext font]'));
  const ids = hydrationHints(doc, { tz: 'UTC', age: 1, put: [{ tagName: 'DIV', id: 'row-jo@example.test' }, { tagName: 'DIV', id: 'plate-ABCD123' }] });
  assert.ok(ids.endsWith(' put[div#row-@ div#plate-A9]'), ids);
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

test('REQ-1302: a hydration report says where the page differs, with shapes and never a text of the page', () => {
  const el = (tag: string, mark: string, ...kids: Array<DiffNode | string>): DiffNode => ({ nodeType: 1, nodeName: tag.toUpperCase(), nodeValue: null, className: '', id: '', getAttribute: (n) => (n === 'data-testid' ? mark : null),
    childNodes: kids.map((k) => (typeof k === 'string' ? { nodeType: 3, nodeName: '#text', nodeValue: k, childNodes: [] } : k)) });
  const page = (t: string, ...more: DiffNode[]) => el('section', 'bk-CC-1042', el('p', '', 'same'), el('p', 'due', t), ...more);
  const diff = (a: DiffNode, b: DiffNode) => hydrationDiff([{ removedNodes: [a], addedNodes: [] }, { removedNodes: [], addedNodes: [el('div', 'other'), b] }]);
  assert.equal(diff(page('Sam Example, 2:05\u202fp.m.'), page('Sam Example, 14:05')), 'section[bk-A-9] > p[due]: server "A A, 9:99\\u202fa.a.", browser "A A, 99:99"');
  assert.equal(diff(page('x'), page('x', el('ul', 'late'))), 'section[bk-A-9]: only in the browser ul[late]');
  assert.equal(diff(page('x', el('form', '')), page('x', el('div', ''))), 'section[bk-A-9]: server form, browser div');
  // a row's mark can hold whose row it is
  for (const [mark, said] of [['team-person@example.test', 'team-@'], ['dr-plate-ABCD123', 'dr-plate-A9'], ['lane-9ABC123', 'lane-9A9'], ['cal-group-Sam Example', 'cal-group-A A']] as const)
    assert.equal(diff(el('p', mark, 'x'), el('p', mark, 'xy z')), `p[${said}]: server "a", browser "a a"`);
  const lost = el('p', 'note', 'x');
  assert.equal(hydrationDiff([{ target: el('footer', 'site'), removedNodes: [lost], addedNodes: [] }]), 'footer[site]: only on the server p[note]');
  // REQ-542: an element nobody sees, in the part that holds the page's title and description, is named; Next's own moves are not
  const unseen = (target: DiffNode) => ({ target, removedNodes: [el('link', '')], addedNodes: [] });
  assert.equal(hydrationDiff([unseen(el('div', '')), unseen(el('body', ''))]), 'div: only on the server link (unseen)');
  assert.equal(hydrationDiff([unseen(el('head', '')), unseen(el('body', ''))]), null);
  // REQ-542 (Jan 2 2027): only what another script put in before React differs: not ours. Anything else beside it: ours
  const mark: DiffNode = { nodeType: 8, nodeName: '#comment', nodeValue: '$', childNodes: [] };
  const body = el('body', ''), ext = el('div', 'ext-root', el('p', '', 'Hi')), inMain = el('div', 'bar');
  const redraw = (was: DiffNode[], now: DiffNode[]) => was.map((n) => ({ target: body, removedNodes: [n] as DiffNode[], addedNodes: [] as DiffNode[] })).concat(now.map((n) => ({ target: body, removedNodes: [], addedNodes: [n] })));
  const main = (t: string, ...more: DiffNode[]) => { const m = el('main', 'main', el('p', 'due', t), ...more); (m.childNodes as DiffNode[]).push(mark); return m; };
  const first = redraw([ext, main('x')], [main('x'), el('div', 'ptr-stage')]);
  assert.equal(hydrationDiff(first), 'body: only on the server div[ext-root]');
  assert.deepEqual([putByOthers(first, [ext]), putByOthers(first, [])], [true, false]);
  assert.equal(putByOthers(redraw([main('x', inMain)], [main('x')]), [inMain]), true);
  assert.equal(putByOthers(redraw([ext, main('x')], [main('x y')]), [ext]), false, 'our own text differs too');
  assert.equal(putByOthers(redraw([main('x')], [main('x')]), [ext]), false, 'what they put in was not in the part drawn again');
  const text = (v: string): DiffNode => ({ nodeType: 3, nodeName: '#text', nodeValue: v, childNodes: [] });
  assert.equal(putByOthers(redraw([ext, main('x')], [el('div', 'ours'), main('x')]), [ext]), false, 'a part of ours only the browser drew');
  assert.equal(putByOthers(redraw([ext, text('Mon'), main('x')], [text('Tue'), main('x')]), [ext]), false, 'our own text, directly in the part');
  const part = (t: DiffNode, ...n: DiffNode[]) => ({ target: t, removedNodes: [el('link', ''), el('p', '', 'x'), mark, ...n] as DiffNode[], addedNodes: [el('link', ''), el('p', '', 'x')] });
  assert.equal(hydrationDiff([part(el('div', 'part'))]), null, 'a Suspense part inside an element, drawn again the same');
  const bare = () => el('main', 'main', el('p', '', 'x'));
  assert.equal(hydrationDiff(redraw([bare()], [bare(), el('div', 'ptr-stage')])), "nothing that shows: the page had lost React's comments");
  // REQ-1514: a mismatch on a page of another build is a stale build for the database (app.client_error_kind), any other report stays as it is
  const was = 'Minified React error #418 at div[cal]';
  assert.match(oldPageReport(was, 'b1', 'b2')!, /older or newer deployment: Minified React error #418/);
  assert.match(oldPageReport(was, undefined, 'b2')!, /older or newer deployment/);
  assert.deepEqual([oldPageReport(was, 'b2', 'b2'), oldPageReport(was, 'b1', ''), oldPageReport('x is not a function', 'b1', 'b2')], [was, was, 'x is not a function']);
  // #419: without a digest the answer was cut off, with one the server failed
  assert.deepEqual([cutOff('Minified React error #419; visit', undefined), cutOff('Minified React error #419; visit', '385313'), cutOff('Minified React error #418; visit')], [true, false, false]);
});

test('REQ-1526: an iPhone that cannot read its own storage is no crash of the page', () => assert.ok(NOISE.test('The I/O read operation failed.') && !NOISE.test('Cannot read properties of undefined')));
