// The owner guide's published HTML (web/src/features/guides/markdown.ts renders it once, at publish) read into blocks the
// app draws natively: tasks, headings, paragraphs, lists, numbered steps, screenshots with their pins and highlights,
// tip boxes, tables, flows and phone rows. Only the markup that renderer makes is known; anything else keeps its text.
// No imports besides the guide's search words, so the unit tests read it in Node.
import { guideHas, guideWords } from '../../../../web/src/features/app-words/owner-account.ts';

export interface Inline { text: string; b?: boolean; em?: boolean; mono?: boolean; href?: string }
export interface GuideFig { src: string; alt: string; width?: number; height?: number; phone: boolean; address?: string;
  pins: Array<{ n: string; x: number; y: number }>; boxes: Array<{ x: number; y: number; w: number; h: number }>; caption: Inline[] }
export type GBlock =
  | { t: 'task'; id: string; title: Inline[]; text: string; blocks: GBlock[] }
  | { t: 'h3' | 'p'; inl: Inline[] }
  | { t: 'ul'; items: Inline[][] }
  | { t: 'ol'; items: Array<{ n: string; inl: Inline[] }> }
  | { t: 'fig'; fig: GuideFig }
  | { t: 'box'; label: string | null; warn: boolean; inl: Inline[] }
  | { t: 'table'; head: Inline[][]; rows: Inline[][][] }
  | { t: 'flow'; items: Array<{ n: string; a: Inline[]; d: Inline[] }> }
  | { t: 'phones'; items: Array<{ n: string; cap: Inline[]; fig: GuideFig | null }> };

interface El { tag: string; attrs: Record<string, string>; kids: Node[] }
type Node = El | string;
const VOID = new Set(['img', 'br', 'hr']);
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e.toLowerCase()] ?? m);

/** A small tree of the HTML: elements with their attributes, and text. Unclosed tags close with their parent. */
export function parseHtml(html: string): El {
  const root: El = { tag: '#root', attrs: {}, kids: [] };
  const stack: El[] = [root];
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+|<)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const top = stack[stack.length - 1]!;
    if (m[5] !== undefined) { top.kids.push(decode(m[5])); continue; }
    if (!m[2]) continue;
    const tag = m[2].toLowerCase();
    if (m[1]) {
      const at = stack.map((e) => e.tag).lastIndexOf(tag);
      if (at > 0) stack.length = at;
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const a of (m[3] ?? '').matchAll(/([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) attrs[a[1]!.toLowerCase()] = decode(a[2] ?? a[3] ?? a[4] ?? '');
    const el: El = { tag, attrs, kids: [] };
    top.kids.push(el);
    if (!VOID.has(tag) && !m[4]) stack.push(el);
  }
  return root;
}

const isEl = (n: Node): n is El => typeof n !== 'string';
const has = (e: El, c: string) => (e.attrs.class ?? '').split(/\s+/).includes(c);
const kidEls = (e: El) => e.kids.filter(isEl);
const find = (e: El, ok: (x: El) => boolean): El | null => { for (const k of kidEls(e)) { if (ok(k)) return k; const d = find(k, ok); if (d) return d; } return null; };
const findAll = (e: El, ok: (x: El) => boolean, out: El[] = []): El[] => { for (const k of kidEls(e)) { if (ok(k)) out.push(k); else findAll(k, ok, out); } return out; };
export const textOf = (n: Node): string => (typeof n === 'string' ? n : n.kids.map(textOf).join(''));
const squash = (s: string) => s.replace(/\s+/g, ' ');

/** Inline text runs: bold (a button's name), italic, a site address in mono, links. */
export function inline(n: Node, f: Omit<Inline, 'text'> = {}): Inline[] {
  if (typeof n === 'string') return n ? [{ text: squash(n), ...f }] : [];
  const g = { ...f };
  if (n.tag === 'b' || n.tag === 'strong') g.b = true;
  if (n.tag === 'em' || n.tag === 'i') g.em = true;
  if (n.tag === 'a' && n.attrs.href) g.href = n.attrs.href;
  if (n.tag === 'span' && has(n, 'gd-url')) g.mono = true;
  if (n.tag === 'br') return [{ text: '\n', ...f }];
  return n.kids.flatMap((k) => inline(k, g));
}
const style = (e: El) => Object.fromEntries((e.attrs.style ?? '').split(';').map((p) => p.split(':').map((x) => x.trim())).filter((p) => p.length === 2 && p[0]).map(([k, v]) => [k!, v!]));
const pct = (v: string | undefined) => { const n = parseFloat(v ?? ''); return Number.isFinite(n) ? n : 0; };

function figOf(fig: El): GuideFig | null {
  const img = find(fig, (x) => x.tag === 'img');
  if (!img?.attrs.src) return null;
  const w = Number(img.attrs.width), h = Number(img.attrs.height);
  const addr = find(fig, (x) => has(x, 'gd-addr'));
  const cap = find(fig, (x) => x.tag === 'figcaption');
  return {
    src: img.attrs.src, alt: img.attrs.alt ?? '', ...(w > 0 && h > 0 ? { width: w, height: h } : {}), phone: !!find(fig, (x) => has(x, 'gd-phone')),
    ...(addr ? { address: textOf(addr) } : {}),
    pins: findAll(fig, (x) => has(x, 'gd-pin')).map((p) => ({ n: textOf(p), x: pct(style(p).left), y: pct(style(p).top) })),
    boxes: findAll(fig, (x) => has(x, 'gd-hl')).map((b) => { const s = style(b); return { x: pct(s.left), y: pct(s.top), w: pct(s.width), h: pct(s.height) }; }),
    caption: cap ? inline(cap) : []
  };
}

function blocks(nodes: Node[]): GBlock[] {
  const out: GBlock[] = [];
  for (const n of nodes) {
    if (!isEl(n)) { if (n.trim()) out.push({ t: 'p', inl: inline(n) }); continue; }
    if (n.tag === 'section' && has(n, 'gd-task')) {
      const h = find(n, (x) => x.tag === 'h2');
      out.push({ t: 'task', id: n.attrs.id ?? '', title: h ? inline(h) : [], text: squash(textOf(n)), blocks: blocks(n.kids.filter((k) => k !== h)) });
    } else if (n.tag === 'h2' || n.tag === 'h3' || n.tag === 'h4') out.push({ t: 'h3', inl: inline(n) });
    else if (n.tag === 'p') out.push({ t: 'p', inl: inline(n) });
    else if (n.tag === 'ul') out.push({ t: 'ul', items: kidEls(n).filter((x) => x.tag === 'li').map((li) => inline(li)) });
    else if (n.tag === 'ol' && has(n, 'gd-flow')) {
      out.push({ t: 'flow', items: kidEls(n).filter((x) => x.tag === 'li').map((li, k) => {
        const [b, a, d] = [find(li, (x) => x.tag === 'b'), find(li, (x) => x.tag === 'span'), find(li, (x) => x.tag === 'em')];
        return { n: b ? textOf(b) : String(k + 1), a: a ? inline(a) : [], d: d ? inline(d) : [] };
      }) });
    } else if (n.tag === 'ol') {
      const start = Number(n.attrs.start) || 1;
      out.push({ t: 'ol', items: kidEls(n).filter((x) => x.tag === 'li').map((li, k) => {
        const num = find(li, (x) => has(x, 'gd-n'));
        return { n: num ? textOf(num) : String(start + k), inl: li.kids.filter((x) => x !== num).flatMap((x) => inline(x)) };
      }) });
    } else if (n.tag === 'figure') { const f = figOf(n); if (f) out.push({ t: 'fig', fig: f }); }
    else if (n.tag === 'aside' && has(n, 'gd-box')) {
      const lbl = find(n, (x) => has(x, 'gd-lbl'));
      out.push({ t: 'box', label: lbl ? textOf(lbl) : null, warn: has(n, 'gd-box--warn'), inl: n.kids.filter((x) => x !== lbl).flatMap((x) => inline(x)) });
    } else if (n.tag === 'table') {
      const head = find(n, (x) => x.tag === 'thead');
      const rowsOf = (e: El) => findAll(e, (x) => x.tag === 'tr').map((tr) => kidEls(tr).filter((c) => c.tag === 'td' || c.tag === 'th').map((c) => inline(c)));
      const body = find(n, (x) => x.tag === 'tbody') ?? n;
      out.push({ t: 'table', head: head ? rowsOf(head)[0] ?? [] : [], rows: rowsOf(body) });
    } else if (n.tag === 'div' && has(n, 'gd-phones')) {
      out.push({ t: 'phones', items: kidEls(n).filter((x) => has(x, 'gd-pcell')).map((cell, k) => {
        const capEl = find(cell, (x) => has(x, 'gd-pcap'));
        const num = capEl ? find(capEl, (x) => has(x, 'gd-n')) : null;
        const fig = find(cell, (x) => x.tag === 'figure');
        return { n: num ? textOf(num) : String(k + 1), cap: capEl ? capEl.kids.filter((x) => x !== num).flatMap((x) => inline(x)) : [], fig: fig ? figOf(fig) : null };
      }) });
    } else out.push(...blocks(n.kids));
  }
  return out;
}

/** One guide section's HTML as blocks. */
export const guideBlocks = (html: string): GBlock[] => blocks(parseHtml(html).kids);

/** The guide's search, as the site's (GuideClient): a task shows when every word is in it or in its section's title; a
 *  section without tasks when its own text holds them. The count is the number of parts that match. */
export function guideSearch(sections: Array<{ id: string; title: string; text: string; blocks: GBlock[] }>, q: string): { words: string[]; hidden: Set<string>; hits: number } {
  const words = guideWords(q);
  const hidden = new Set<string>();
  let hits = 0;
  if (!words.length) return { words, hidden, hits };
  for (const s of sections) {
    const tasks = s.blocks.filter((b): b is Extract<GBlock, { t: 'task' }> => b.t === 'task');
    let shown = 0;
    for (const t of tasks) { if (guideHas(words, t.text, s.title)) shown++; else hidden.add(`${s.id}:${t.id}`); }
    const own = tasks.length === 0 && guideHas(words, s.title, s.text);
    if (!(own || shown > 0)) hidden.add(s.id);
    hits += tasks.length ? shown : own ? 1 : 0;
  }
  return { words, hidden, hits };
}
