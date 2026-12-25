// What the crash listener leaves out (0433; r40). Pure, unit-tested (noise.test.ts).
// Noise that is not a crash: the stale build guard handles chunk errors, and ResizeObserver loop notices and cancelled
// requests are harmless.
export const NOISE = /ResizeObserver loop|skipTransition\(\) was called|^Script error\.?$|ChunkLoadError|Loading chunk|Failed to load chunk|MetaMask|chrome-extension:|moz-extension:|safari-web-extension:|Loading CSS chunk|AbortError|The user aborted|cancelled|Load failed/i;

/** REQ-1059: a hydration error (React #418, #423, #425) says only that the HTML did not match, and React then renders the
 *  part again in the browser, so the cause is gone before anyone looks. Its report carries what changed the page before
 *  React: attributes on <html> and <body>, elements directly in <body> that React does not own (an extension's or a
 *  translator's), <font> elements (a translated page) and tel: links (iPhone phone detection). Names only, no text. */
export type HintDoc = { documentElement: { getAttributeNames(): string[] }; body: { getAttributeNames(): string[]; children: ArrayLike<object> } | null;
  querySelectorAll(sel: string): { length: number } };
export const HYDRATION = /#4(18|23|25)\b/;
export function hydrationHints(doc: HintDoc): string {
  const ours = (el: object) => Object.keys(el).some((k) => k.startsWith('__react'));
  const name = (el: object) => { const e = el as { tagName?: string; id?: string }; return `${String(e.tagName ?? '?').toLowerCase()}${e.id ? `#${e.id}` : ''}`; };
  const foreign = doc.body ? Array.from(doc.body.children).filter((el) => !ours(el) && !/^(script|style|noscript|link|template)$/i.test(String((el as { tagName?: string }).tagName))).map(name) : [];
  return `hints html[${doc.documentElement.getAttributeNames().join(' ')}] body[${doc.body?.getAttributeNames().join(' ') ?? ''}] foreign[${foreign.slice(0, 8).join(' ')}]`
    + ` font=${doc.querySelectorAll('font').length} tel=${doc.querySelectorAll('a[href^="tel:"]').length}`;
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
