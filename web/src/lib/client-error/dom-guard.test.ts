// r47: the translation guard (dom-guard.ts).
//   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOM_GUARD_SCRIPT, HYDRATION_WATCH_SCRIPT } from './dom-guard.ts';
import { putByOthers, type DiffNode } from './noise.ts';

class FakeNode {
  parentNode: FakeNode | null = null;
  kids: FakeNode[] = [];
  removeChild(c: FakeNode) { const i = this.kids.indexOf(c); if (i < 0) throw new Error('NotFoundError'); this.kids.splice(i, 1); c.parentNode = null; return c; }
  insertBefore(n: FakeNode, r: FakeNode | null) {
    if (r && r.parentNode !== this) throw new Error('NotFoundError');
    const i = r ? this.kids.indexOf(r) : this.kids.length; this.kids.splice(i, 0, n); n.parentNode = this; return n;
  }
}
function setup() {
  const w = { Node: class extends FakeNode {} } as unknown as { Node: typeof FakeNode; __ccDomGuard?: { rescued: number } };
  new Function('window', DOM_GUARD_SCRIPT)(w);
  return w;
}

test('a node the translator moved: removing or inserting beside it no longer throws', () => {
  const w = setup();
  const a = new w.Node(), b = new w.Node(), stray = new w.Node();
  a.insertBefore(b, null);
  assert.equal(a.removeChild(stray), stray);
  a.insertBefore(new w.Node(), stray);
  assert.equal(a.kids.length, 2);
  assert.equal(w.__ccDomGuard?.rescued, 2);
});
test('normal calls are unchanged, and a second run does not wrap again', () => {
  const w = setup();
  const p1 = w.Node.prototype.removeChild;
  new Function('window', DOM_GUARD_SCRIPT)(w);
  assert.equal(w.Node.prototype.removeChild, p1);
  const a = new w.Node(), b = new w.Node(), c = new w.Node();
  a.insertBefore(b, null); a.insertBefore(c, b);
  assert.deepEqual(a.kids, [c, b]);
  a.removeChild(b);
  assert.deepEqual(a.kids, [c]);
  assert.equal(w.__ccDomGuard?.rescued, 0);
});

test('REQ-542: what another script put in the page before React is kept, our own HTML and streamed parts are not', () => {
  type N = { nodeName: string; nodeType: number; parentNode: N | null; contains(x: N | null): boolean };
  const n = (nodeName: string, parentNode: N | null, nodeType = 1): N => ({ nodeName, nodeType, parentNode, contains(x) { for (; x; x = x.parentNode) if (x === this) return true; return false; } });
  const body = n('BODY', null), title = n('DIV', body), head = n('HEADER', body), main = n('MAIN', body), p = n('P', main), foot = n('FOOTER', body);
  let look: (r: unknown[]) => void = () => {}, fail: (e: unknown) => void = () => {};
  const w = { document: { body }, WeakSet, WeakMap, setTimeout() {}, addEventListener(k: string, f: typeof fail) { if (k === 'error') fail = f; },
    MutationObserver: class { constructor(f: typeof look) { look = f; } observe() {} takeRecords() { return []; } }, $RC() {} } as unknown as { $RC?: unknown; __ccHyd: { p: N[] } };
  new Function('window', HYDRATION_WATCH_SCRIPT)(w);
  const found = () => { fail({ message: 'Minified React error #418; visit' }); return w.__ccHyd.p; };
  const put = (node: N, previousSibling: N | null, nextSibling: N | null = null) => ({ target: node.parentNode, addedNodes: [node], previousSibling, nextSibling });
  look([put(title, null), put(head, title), put(main, head), put(p, null), put(foot, main)]);
  look([put(n('SECTION', main), null, n('#comment', main, 8)), put(n('SECTION', main), null, n('TEMPLATE', main))]); // React's streamed parts
  const holder = n('DIV', body), part = n('SECTION', holder), field = n('INPUT', part); // a part read in its hidden holder, then moved up into <main>
  look([put(holder, foot), put(part, null), put(field, null), { ...put(part, null, n('#comment', main, 8)), target: main }]);
  part.parentNode = main;
  look([put(n('EXT-WIDGET', body), null, title), put(n('DIV', body), holder)]); // React walks past these in <body>
  assert.deepEqual(found(), []);
  const theirs = [n('DIV', body), n('DIV', main), n('LINK', title)];
  look([put(theirs[0]!, null, title), put(theirs[1]!, p), put(theirs[2]!, null)]);
  assert.deepEqual(found(), theirs);
  // a box React skips (another tag follows it) is not kept: a Suspense part of ours that differs is not excused by it
  const first = n('DIV', body);
  look([put(first, null, n('SCRIPT', body))]);
  assert.deepEqual(found(), theirs);
  const el = (x: N, ...childNodes: DiffNode[]) => Object.assign(x, { nodeValue: null, childNodes }) as unknown as DiffNode;
  const ours = el(n('MAIN', body)), records = [{ removedNodes: [el(first), ours], addedNodes: [] }, { removedNodes: [], addedNodes: [el(n('MAIN', body))] }];
  assert.equal(putByOthers(records, w.__ccHyd.p as unknown as DiffNode[]), false);
  delete w.$RC; // a page with no streamed part (the home page): before a comment too
  assert.equal(found().length, 6);
  Object.assign(body, { __reactFiber$x: {} });
  look([put(n('DIV', body), null, title)]);
  assert.equal(found().length, 6); // React has begun: what moves now is its own
});
