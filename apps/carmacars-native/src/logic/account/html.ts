// The guides' HTML (rendered once from their Markdown when an Admin publishes, web/src/features/guides/markdown.ts) as a
// tree the app draws with native views. The renderer escapes everything the author typed, so the markup is a small,
// known set of tags; anything else is kept as its text. No imports.
export type HtmlNode = string | { tag: string; cls: string; attrs: Record<string, string>; kids: HtmlNode[] };

const VOID = new Set(['img', 'br', 'hr', 'input', 'source']);
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' };
export const decode = (s: string) => s.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
  if (ENT[e.toLowerCase()] !== undefined) return ENT[e.toLowerCase()]!;
  if (/^#x/i.test(e)) return String.fromCodePoint(parseInt(e.slice(2), 16));
  if (e.startsWith('#')) return String.fromCodePoint(parseInt(e.slice(1), 10));
  return m;
});

/** The tree of an HTML fragment. Unclosed tags close at the end; a stray closing tag is ignored. */
export function parseHtml(html: string): HtmlNode[] {
  const root: { kids: HtmlNode[] } = { kids: [] };
  const stack: Array<{ tag: string; kids: HtmlNode[] }> = [{ tag: '', kids: root.kids }];
  const re = /<\/?([a-zA-Z][a-zA-Z0-9]*)([^>]*)>|([^<]+)|(<)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const top = stack[stack.length - 1]!;
    if (m[3] !== undefined || m[4] !== undefined) { top.kids.push(decode(m[3] ?? '<')); continue; }
    const tag = m[1]!.toLowerCase();
    if (m[0].startsWith('</')) {
      const at = stack.map((x) => x.tag).lastIndexOf(tag);
      if (at > 0) stack.length = at;
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const a of m[2]!.matchAll(/([a-zA-Z_:-]+)(?:="([^"]*)")?/g)) attrs[a[1]!.toLowerCase()] = decode(a[2] ?? '');
    const node = { tag, cls: attrs.class ?? '', attrs, kids: [] as HtmlNode[] };
    top.kids.push(node);
    if (!VOID.has(tag) && !m[2]!.trim().endsWith('/')) stack.push({ tag, kids: node.kids });
  }
  return root.kids;
}

/** All the text inside a node. */
export const textOf = (n: HtmlNode): string => (typeof n === 'string' ? n : n.kids.map(textOf).join(''));
/** The tasks of a chapter (its h2 sections), for the contents. */
export function tasksOf(nodes: HtmlNode[]): Array<{ id: string; title: string }> {
  const out: Array<{ id: string; title: string }> = [];
  const walk = (xs: HtmlNode[]) => { for (const n of xs) if (typeof n !== 'string') {
    if (n.tag === 'section' && n.cls.includes('gd-task')) { const h = n.kids.find((k) => typeof k !== 'string' && k.tag === 'h2'); out.push({ id: n.attrs.id ?? '', title: h ? textOf(h).trim() : '' }); }
    else walk(n.kids);
  } };
  walk(nodes);
  return out;
}
