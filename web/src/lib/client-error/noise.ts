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

/** r40: an error thrown by a script that is not ours (a browser extension, a password manager or autofill, a translator):
 *  the file it came from is another origin, or its stack has frames and none of them is on this site. */
export function foreignError(origin: string, filename: string | null | undefined, stack: string | null | undefined): boolean {
  if (filename && /^[a-z-]+:\/\//i.test(filename) && !filename.startsWith(origin)) return true;
  const frames = (stack ?? '').split('\n').filter((l) => /:\d+:\d+\)?\s*$/.test(l));
  return frames.length > 0 && !frames.some((l) => l.includes(origin) || l.includes('/_next/'));
}
