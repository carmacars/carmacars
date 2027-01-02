// What the crash listener leaves out (0433; r40). Pure, unit-tested (noise.test.ts).
// Noise that is not a crash: the stale build guard handles chunk errors, and ResizeObserver loop notices and cancelled
// requests are harmless, and so is a promise of a page being closed (iPhone Safari, REQ-1405). "The I/O read
// operation failed" is Safari's own storage, or a photo still in iCloud (REQ-1526; Chrome's NotReadableError is read the same way). Only a browser
// extension calls runtime.sendMessage.
export const NOISE = /ResizeObserver loop|skipTransition\(\) was called|browsing context is going away|runtime\.sendMessage\(\)|^Script error\.?$|ChunkLoadError|Loading chunk|Failed to load chunk|MetaMask|chrome-extension:|moz-extension:|safari-web-extension:|Loading CSS chunk|AbortError|The user aborted|cancelled|Load failed|I\/O read operation failed/i;

/** REQ-1059: a hydration error (React #418, #423, #425) says only that the HTML did not match, and React then renders the
 *  part again in the browser, so the cause is gone before anyone looks. Its report carries what changed the page before
 *  React: attributes on <html> and <body>, elements directly in <body> that React does not own (an extension's or a
 *  translator's), <font> elements (a translated page) and tel: links (iPhone phone detection). Names only, no text. */
export type HintDoc = { documentElement: { getAttributeNames(): string[] }; body: { getAttributeNames(): string[]; children: ArrayLike<object> } | null;
  querySelectorAll(sel: string): { length: number } };
export const HYDRATION = /#4(18|23|25)\b/;
/** REQ-1514 (Jan 1 2027): a page opened before a deploy comes back from the browser's own copy (a restored tab), with its old HTML and
 *  its old script files, so a mismatch that is fixed is reported again. Such a report is kept and never raises a To do: the words are
 *  the ones app.client_error_kind reads as stale_build. A page that sends no build is older than this rule. */
export const oldPageReport = (message: string | undefined, page: unknown, live: string): string | undefined =>
  message && live && page !== live && HYDRATION.test(message) ? `On a page of an older or newer deployment: ${message}`.slice(0, 500) : message;
/** tz and age (REQ-1302): the browser's time zone and the seconds since the page was asked for: a clock or zone read during render. */
export function hydrationHints(doc: HintDoc, at?: { tz: string; age: number; put?: readonly object[] }): string {
  const ours = (el: object) => Object.keys(el).some((k) => k.startsWith('__react'));
  const name = (el: object) => { const e = el as { tagName?: string; id?: string }; return `${String(e.tagName ?? 'text').toLowerCase()}${e.id ? `#${markShape(e.id)}` : ''}`; };
  const foreign = doc.body ? Array.from(doc.body.children).filter((el) => !ours(el) && !/^(script|style|noscript|link|template)$/i.test(String((el as { tagName?: string }).tagName))).map(name) : [];
  return `hints html[${doc.documentElement.getAttributeNames().join(' ')}] body[${doc.body?.getAttributeNames().join(' ') ?? ''}] foreign[${foreign.slice(0, 8).join(' ')}]`
    + ` font=${doc.querySelectorAll('font').length + (at?.put ?? []).filter((e) => (e as { tagName?: string }).tagName === 'FONT').length} tel=${doc.querySelectorAll('a[href^="tel:"]').length}${at ? ` tz=${at.tz} age=${at.age}s` : ''}${at?.put?.length ? ` put[${at.put.slice(0, 8).map(name).join(' ')}]` : ''}`;
}

/** REQ-1302 (Dec 25): React #419 without a digest: the page's answer stopped before its last part arrived (the connection
 *  dropped, the server restarted) and React drew that part in the browser, so the person has the whole page. A part that
 *  threw on the server carries a digest, and is reported as it is. */
export const cutOff = (message: string, digest?: string): boolean => /#419\b/.test(message) && !digest;

/** REQ-1302 (Dec 25): where the server's page and the browser's differ, from what React took out and put in when it drew the
 *  part again (HYDRATION_WATCH_SCRIPT). Elements by tag, test id, id or class; texts as their shape only: every word is "a"
 *  (or "A"), every digit 9, a special space by its code. No text of the page leaves the browser. null: nothing differs. */
export type DiffNode = { nodeType: number; nodeName: string; nodeValue: string | null; childNodes: ArrayLike<DiffNode>; id?: string; className?: unknown; getAttribute?(n: string): string | null };
export type DiffRecord = { target?: DiffNode; removedNodes: ArrayLike<DiffNode>; addedNodes: ArrayLike<DiffNode> };
export function textShape(s: string): string {
  return s.replace(/\p{Lu}[\p{L}\p{M}]*/gu, 'A').replace(/(?!A)\p{L}[\p{L}\p{M}]*/gu, 'a').replace(/\p{N}/gu, '9').replace(/[^\x20-\x7e]/gu, (c) => `\\u${c.codePointAt(0)!.toString(16)}`).slice(0, 60);
}
/** A test id or an id can hold what its row is about (an email, a plate, a name): only the part we wrote is kept. */
const markShape = (m: string): string => (m.includes('@') ? `${m.slice(0, m.indexOf('-') + 1)}@` : m)
  .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, 'uuid').replace(/[^a-z-][^-]*(?=-|$)/g, (w) => textShape(w).replace(/9+/g, '9')).slice(0, 40);
const nodeLabel = (n: DiffNode): string => {
  if (n.nodeType !== 1) return n.nodeType === 3 ? 'text' : 'comment';
  const mark = n.getAttribute?.('data-testid') || n.id || (typeof n.className === 'string' ? n.className.trim().split(/\s+/)[0] : '');
  return `${n.nodeName.toLowerCase()}${mark ? `[${markShape(mark)}]` : ''}`;
};
const NONE: ReadonlySet<DiffNode> = new Set();
const drawn = (n: DiffNode, skip: ReadonlySet<DiffNode>): DiffNode[] => Array.from(n.childNodes).filter((c) => !skip.has(c) && (c.nodeType === 1 || (c.nodeType === 3 && !!c.nodeValue)));
const some = (n: DiffNode, test: (x: DiffNode) => boolean): boolean => test(n) || Array.from(n.childNodes).some((c) => some(c, test));
function firstDifference(a: DiffNode, b: DiffNode, path: string[], skip: ReadonlySet<DiffNode>): string | null {
  const at = [...path, nodeLabel(a)].slice(-6).join(' > ');
  if (a.nodeName !== b.nodeName) return `${path.slice(-6).join(' > ')}: server ${nodeLabel(a)}, browser ${nodeLabel(b)}`;
  if (a.nodeType === 3) return a.nodeValue === b.nodeValue ? null : `${path.slice(-6).join(' > ')}: server "${textShape(a.nodeValue ?? '')}", browser "${textShape(b.nodeValue ?? '')}"`;
  const x = drawn(a, skip), y = drawn(b, skip);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if (!y[i]) return `${at}: only on the server ${nodeLabel(x[i]!)}`;
    if (!x[i]) return `${at}: only in the browser ${nodeLabel(y[i]!)}`;
    const d = firstDifference(x[i]!, y[i]!, [...path, nodeLabel(a)], skip);
    if (d) return d;
  }
  return null;
}
const UNSEEN = /^(link|script|style|meta|title|template)$/i;
/** skip: nodes to leave out (putByOthers) */
export function hydrationDiff(records: ArrayLike<DiffRecord>, skip: ReadonlySet<DiffNode> = NONE): string | null {
  const all = (k: 'removedNodes' | 'addedNodes') => Array.from(records).flatMap((r) => Array.from(r[k]));
  const els = (k: 'removedNodes' | 'addedNodes') => all(k).filter((n) => n.nodeType === 1 && !skip.has(n) && !UNSEEN.test(n.nodeName));
  const added = els('addedNodes'), removed = els('removedNodes');
  let alone: DiffNode | null = null;
  for (const was of removed.slice(0, 40)) {
    const i = added.findIndex((n) => nodeLabel(n) === nodeLabel(was));
    if (i < 0) { alone ??= was; continue; }
    const d = firstDifference(was, added.splice(i, 1)[0]!, [], skip);
    if (d) return d.slice(0, 300);
  }
  // REQ-542 (Jan 2 2027): the same page drawn again whole, and the comments React marks its parts with are not in the old one: something
  // that rewrites pages (a data saver, a virus scanner, an extension) took them out. This report said nothing before.
  if (!alone && removed.length && !all('removedNodes').some((n) => some(n, (c) => c.nodeType === 8 && /^\/?[$&]/.test(c.nodeValue ?? '')))) return "nothing that shows: the page had lost React's comments";
  // an element with no counterpart: the server had one that React did not draw, or the other way round
  if (!alone && !added.length) {
    // REQ-542 (Dec 25): a part that draws nothing (Next's metadata) held an element nobody sees, put there by another script: named
    // here, or the report says nothing. What moves in the head and <body> itself is Next's own.
    const again = all('addedNodes').filter((n) => UNSEEN.test(n.nodeName)).map(nodeLabel); // one drawn again is no difference
    const gone = new Set(all('removedNodes').filter((n) => { if (!UNSEEN.test(n.nodeName) || skip.has(n)) return false; const i = again.indexOf(nodeLabel(n)); if (i >= 0) again.splice(i, 1); return i < 0; }));
    const r = Array.from(records).reverse().find((x) => x.target && !/^(head|html|body|#document)$/i.test(x.target.nodeName) && Array.from(x.removedNodes).some((n) => gone.has(n)));
    return r ? `${nodeLabel(r.target!)}: only on the server ${nodeLabel(Array.from(r.removedNodes).find((n) => gone.has(n))!)} (unseen)`.slice(0, 300) : null;
  }
  const home = Array.from(records).find((r) => Array.from(r[alone ? 'removedNodes' : 'addedNodes']).includes((alone ?? added[0])!))?.target;
  return `${home ? `${nodeLabel(home)}: ` : ''}only ${alone ? 'on the server' : 'in the browser'} ${nodeLabel((alone ?? added[0])!)}`.slice(0, 300);
}

/** REQ-542 (Jan 2 2027): the page differs only by what another script put in it before React began (put: dom-guard.ts): take that out and
 *  the server's page and the browser's are the same (the pull to refresh, which only the browser draws, comes new). Such a report is kept with these words first, which
 *  app.client_error_kind reads as foreign: no crash, no To do. Anything else that differs keeps the report a crash. */
export const BY_OTHERS = 'Another script changed the page before it woke: ';
const BROWSER_ONLY = /^div\[ptr(-stage)?\]$/; // PullToRefresh.tsx: its server snapshot is "off"
export function putByOthers(records: ArrayLike<DiffRecord>, put: readonly DiffNode[]): boolean {
  const skip = new Set(put);
  if (!skip.size || !Array.from(records).some((r) => Array.from(r.removedNodes).some((n) => some(n, (c) => skip.has(c))))) return false;
  for (const r of Array.from(records)) for (const n of Array.from(r.addedNodes)) if (BROWSER_ONLY.test(nodeLabel(n))) skip.add(n);
  // hydrationDiff compares elements: a text directly in the part drawn again is compared here
  const texts = (k: 'removedNodes' | 'addedNodes') => JSON.stringify(Array.from(records).flatMap((r) => Array.from(r[k])).filter((n) => n.nodeType === 3 && !!n.nodeValue && !skip.has(n)).map((n) => n.nodeValue));
  return hydrationDiff(records, skip) === null && texts('removedNodes') === texts('addedNodes');
}

/** REQ-542: what did not match, from the error's own link (its query is not kept with the message): text or HTML (an element). */
export const hydrationKind = (m: string): string => `kind=${/args(?:\[\]|%5B%5D)=(text|HTML)/.exec(m)?.[1] ?? 'unknown'}`;

/** REQ-1059 (Dec 22): an error from another window (an iframe, or a script an extension or autofill puts in the page) is not
 *  `instanceof Error` here, though it has a name, a message and a stack. Read as the error it is, its stack says whose it is
 *  (foreignError) and its report names it, not "Unknown error". null: not an error. */
export function asError(e: unknown): Error | null {
  if (e instanceof Error) return e;
  if (typeof e !== 'object' || e === null) return null;
  const o = e as { name?: unknown; message?: unknown; stack?: unknown };
  return typeof o.name === 'string' && typeof o.message === 'string' && typeof o.stack === 'string' ? (e as Error) : null;
}

/** r40: an error thrown by a script that is not ours (a browser extension, a password manager or autofill, a translator):
 *  the file it came from is another origin, or its stack has frames and none of them is on this site. */
export function foreignError(origin: string, filename: string | null | undefined, stack: string | null | undefined): boolean {
  if (filename && /^[a-z-]+:\/\//i.test(filename) && !filename.startsWith(origin)) return true;
  const frames = (stack ?? '').split('\n').filter((l) => /:\d+:\d+\)?\s*$/.test(l));
  return frames.length > 0 && !frames.some((l) => l.includes(origin) || l.includes('/_next/'));
}

/** REQ-1059 (Dec 22): what a thrown or rejected value that is not an Error is, in one line: its kind and its short fields
 *  (an Event's type and the tag and address, without the query, of the element that failed; a plain object's keys).
 *  "Unknown error" told nothing. */
export function describeThrown(e: unknown): string {
  if (typeof e === 'string') return e.slice(0, 300) || 'Empty string thrown';
  if (e === null || e === undefined) return `Non-error thrown: ${String(e)}`;
  if (typeof e !== 'object') return `Non-error thrown: ${typeof e} ${String(e).slice(0, 120)}`;
  const o = e as Record<string, unknown>;
  const kind = (o.constructor as { name?: string } | undefined)?.name || 'Object';
  const bits: string[] = [];
  for (const k of ['name', 'message', 'type', 'code', 'status', 'reason']) {
    const v = o[k];
    if (typeof v === 'string' || typeof v === 'number') bits.push(`${k}=${String(v).slice(0, 120)}`);
  }
  const t = o.target as { tagName?: unknown; src?: unknown; href?: unknown } | null | undefined;
  if (t && typeof t.tagName === 'string') {
    const at = typeof t.src === 'string' && t.src ? t.src : typeof t.href === 'string' ? t.href : '';
    bits.push(`target=${t.tagName.toLowerCase()}${at ? ' ' + (at.split(/[?#]/)[0] ?? '').slice(0, 160) : ''}`);
  }
  if (!bits.length) bits.push(`keys=${Object.keys(o).slice(0, 8).join(',') || 'none'}`);
  return `Non-error thrown: ${kind} ${bits.join(' ')}`;
}
