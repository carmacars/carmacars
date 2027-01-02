import { createContext, useContext } from 'react';
import type { TextStyle, ViewStyle } from 'react-native';
import { CSS_WIDTHS, cssRulesAt, ROOT_VARS, type CssRule } from './css.gen';
import { appSkin } from './app-skin';

// REQ-844: the website's CSS (css.gen.ts, made by scripts/css-native.mjs) matched to a drawn element by its tag, its
// classes and its ancestors, as the browser does at the window's width (REQ-853: the widest of CSS_WIDTHS that fits, so an
// iPad or a spanned dual screen gets the website's wider layouts, not a stretched phone). The box part styles the element's View; the text part is
// inherited by the text inside it, as CSS color, font and alignment are.

export type Comp = { tag: string; cls: string[] };
export type Hints = { autocol?: boolean; flex?: boolean; grid?: boolean; cols?: number; tracks?: Array<number | 'fr' | 'auto'>; span?: number; start?: number; block?: boolean; nolist?: boolean; gradient?: string; nowrap?: boolean; swipe?: number | `${number}%`; fill?: string; stroke?: string; strokeWidth?: number; dash?: string };
export type Match = { v: ViewStyle; t: TextStyle; h: Hints; any: boolean; hide: boolean; set: Record<string, string>; raw: Record<string, string> };

type Part = { tag: string | null; cls: string[] };
type Rule = { parts: Part[]; v: Record<string, unknown>; t: Record<string, unknown> };
const parse = (sel: string): Part => {
  const m = sel.match(/^([a-z][a-z0-9-]*)?((?:\.[^.]+)*)$/i);
  return { tag: m?.[1]?.toLowerCase() ?? null, cls: m?.[2] ? m[2].slice(1).split('.') : [] };
};
// rules indexed by the last part's first class, or by its tag when it has none; kept in the file's order (specificity, then source)
type Index = Map<string, Array<Rule & { i: number }>>;
const INDEXES = new Map<number, Index>();
function indexAt(w: (typeof CSS_WIDTHS)[number]): Index {
  const hit = INDEXES.get(w);
  if (hit) return hit;
  const index: Index = new Map();
  // the app's own look (app-skin.ts) after the site's rules, so it wins
  ([...(cssRulesAt(w) as CssRule[]), ...appSkin(w)]).forEach(([sel, v, t], i) => {
    const parts = sel.map(parse);
    const last = parts[parts.length - 1];
    if (!last) return;
    const key = last.cls[0] ? `.${last.cls[0]}` : `<${last.tag}`;
    const list = index.get(key) ?? [];
    list.push({ parts, v, t, i });
    index.set(key, list);
  });
  INDEXES.set(w, index);
  return index;
}
/** The rule set for a window this wide: the widest of CSS_WIDTHS that fits (a 1024 px iPad on its side takes 1024). */
export const cssWidthFor = (width: number): (typeof CSS_WIDTHS)[number] => [...CSS_WIDTHS].reverse().find((w) => w <= width) ?? 375;
let active: (typeof CSS_WIDTHS)[number] = 375;
let INDEX: Index = indexAt(375);
/** The renderer sets the window's width before it draws (render.tsx); later matches use that width's rules. */
export function setCssWidth(width: number) {
  const w = cssWidthFor(width);
  if (w !== active) { active = w; INDEX = indexAt(w); }
}

const fits = (p: Part, c: Comp) => (!p.tag || p.tag === c.tag) && p.cls.every((x) => c.cls.includes(x));
/** The ancestor parts in order, each found further up than the one after it (descendant and child combinators alike). */
function upward(parts: Part[], chain: Comp[]): boolean {
  let at = chain.length - 1;
  for (let k = parts.length - 2; k >= 0; k--) {
    while (at >= 0 && !fits(parts[k]!, chain[at]!)) at--;
    if (at < 0) return false;
    at--;
  }
  return true;
}

const cache = new WeakMap<Comp[], Map<string, Match>>();
// matches are kept per width: the same element can look different on a phone and an iPad
const EMPTY: Comp[] = [];
/** A line height in points and one given as a factor ($lh) are one property: the later of the two is the one that counts. */
function own(o: Record<string, unknown>, q: object): Record<string, unknown> {
  const x = q as Record<string, unknown>;
  if (x.lineHeight !== undefined && x.$lh === undefined) delete o.$lh;
  if (x.$lh !== undefined && x.lineHeight === undefined) delete o.lineHeight;
  return Object.assign(o, x);
}
/** The text style passed down to what is inside an element: its parents', then its own. */
export const passText = (parent: TextStyle, mine: TextStyle): TextStyle => own({ ...parent }, mine) as TextStyle;

export function matchCss(tag: string, cls: string[], chain: Comp[] = EMPTY): Match {
  const memo = cache.get(chain) ?? new Map<string, Match>();
  cache.set(chain, memo);
  const k = `${active}|${tag}|${cls.join(' ')}`;
  const hit = memo.get(k);
  if (hit) return hit;
  const me: Comp = { tag, cls };
  const found: Array<Rule & { i: number }> = [];
  for (const key of [...cls.map((c) => `.${c}`), `<${tag}`]) for (const r of INDEX.get(key) ?? []) if (fits(r.parts[r.parts.length - 1]!, me) && upward(r.parts, chain)) found.push(r);
  found.sort((a, b) => a.i - b.i);
  const v: Record<string, unknown> = {}; const t: Record<string, unknown> = {};
  // later rules win property by property, also between a declaration kept as written ($raw) and a resolved one
  const RAW_OF: Record<string, string[]> = { color: ['color'], backgroundColor: ['background', 'background-color'], borderColor: ['border-color', 'border'], borderTopWidth: ['border-top'], borderBottomWidth: ['border-bottom'], borderLeftWidth: ['border-left'], borderRightWidth: ['border-right'] };
  for (const r of found) {
    const raw = { ...(v.$raw as Record<string, string> | undefined), ...(r.v.$raw as Record<string, string> | undefined) };
    for (const k of Object.keys({ ...r.v, ...r.t })) for (const x of RAW_OF[k] ?? []) if (!(r.v.$raw as Record<string, string> | undefined)?.[x]) delete raw[x];
    if ((r.v.$raw as Record<string, string> | undefined)?.color) delete t.color;
    if ((r.v.$raw as Record<string, string> | undefined)?.background || (r.v.$raw as Record<string, string> | undefined)?.['background-color']) delete v.backgroundColor;
    const set = { ...(v.$set as Record<string, string> | undefined), ...(r.v.$set as Record<string, string> | undefined) };
    Object.assign(v, r.v); own(t, r.t);
    // a later rule that shows it undoes an earlier display: none (hidden on a wide screen, shown on a phone)
    if (!r.v.display && (r.v.$flex || r.v.$grid || r.v.$block || r.v.$shown)) delete v.display;
    v.$raw = Object.keys(raw).length ? raw : undefined;
    v.$set = Object.keys(set).length ? set : undefined;
  }
  const h: Hints = { swipe: v.$autocol ? (v.$swipe as Hints['swipe']) ?? undefined : undefined, autocol: !!v.$autocol, flex: !!v.$flex, grid: !!v.$grid, cols: (v.$cols as number) || undefined, tracks: (v.$tracks as Array<number | 'fr' | 'auto'>) || undefined, span: (v.$span as number) || undefined, start: v.$row ? undefined : (v.$start as number) || undefined, block: !!v.$block, nolist: !!v.$nolist, gradient: v.$gradient as string | undefined, nowrap: !!t.$nowrap, fill: v.$fill as string | undefined, stroke: v.$stroke as string | undefined, strokeWidth: v.$strokeWidth as number | undefined, dash: v.$dash as string | undefined };
  const vs: Record<string, unknown> = {}; for (const [x, y] of Object.entries(v)) if (!x.startsWith('$')) vs[x] = y;
  const ts: Record<string, unknown> = {}; for (const [x, y] of Object.entries(t)) if (!x.startsWith('$')) ts[x] = y;
  if (typeof t.$lh === 'number') ts.$lh = t.$lh;
  if (h.flex && !h.grid && vs.flexDirection === undefined) vs.flexDirection = 'row'; // CSS flex lays out in a row unless told
  if (h.grid) delete vs.flexWrap; // a grid never wraps as a flex row does
  if (h.grid && h.autocol) vs.flexDirection = 'row';
  else if (h.grid && !h.cols) vs.flexDirection = 'column';
  // one grid column: align-items is the cell's vertical alignment, and a cell fills the column's width (justify-items stretch)
  if (h.grid && !h.autocol && (h.cols ?? 1) <= 1) { vs.flexDirection = 'column'; vs.alignItems = 'stretch'; }
  const out: Match = { v: vs as ViewStyle, t: ts as TextStyle, h, any: Object.keys(vs).length > 0 || !!h.grid || !!h.flex || !!v.$raw, hide: v.display === 'none', set: (v.$set as Record<string, string>) ?? {}, raw: (v.$raw as Record<string, string>) ?? {} };
  memo.set(k, out);
  return out;
}

/** True when this element is one column at some width of the window and several at another (render.tsx StateGrid). */
export function gridChanges(tag: string, cls: string[], chain: Comp[]): boolean {
  if (!cls.length) return false;
  const was = active;
  const kinds = CSS_WIDTHS.map((w) => { setCssWidth(w); const h = matchCss(tag, cls, chain).h; return h.flex && !h.grid || h.autocol || h.swipe || h.tracks?.includes('auto') ? 'own' : h.tracks ? 'sized' : (h.cols ?? 1) > 1 ? 'even' : 'one'; });
  setCssWidth(was);
  return !kinds.includes('own') && new Set(kinds).size > 1;
}

// ---------------------------------------------------------------- an element's own style (REQ-1322)
/** The style the page wrote on the element itself, as the screen route sends it ("width:40%;backgroundColor:#D0111B",
 *  web/src/features/mobile-api/screen-style.ts): a bar's width, a swatch's colour, a grid's columns. */
export function inlineCss(raw: unknown): { v: ViewStyle; h: Hints; set: Record<string, string> } | null {
  if (typeof raw !== 'string' || !raw) return null;
  const v: Record<string, unknown> = {}; const h: Hints = {}; const set: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const at = part.indexOf(':'); if (at < 1) continue;
    const k = part.slice(0, at), x = part.slice(at + 1);
    if (k.startsWith('--')) set[k] = x;
    else if (k === 'display') { if (x === 'none') v.display = 'none'; else if (x === 'flex') h.flex = true; else if (x === 'grid') h.grid = true; else h.block = true; }
    else if (k === 'listStyle') h.nolist = true;
    else if (k === 'tracks') { h.tracks = x.split(',').map((c) => (c === 'fr' ? 'fr' : Number(c))); h.cols = h.tracks.length; }
    else v[k] = /^-?[\d.]+$/.test(x) ? Number(x) : x;
  }
  // a part the page places by left or top sits over its box (the site's class says position: absolute)
  if (v.position === undefined && (v.left !== undefined || v.top !== undefined)) v.position = 'absolute';
  if (h.flex && v.flexDirection === undefined) v.flexDirection = 'row';
  return { v: v as ViewStyle, h, set };
}

// ---------------------------------------------------------------- declarations that read a custom property set in place
const NAMED: Record<string, string> = { white: '#FFFFFF', black: '#000000', transparent: 'transparent' };
function sub(v: string, vars: Record<string, string>, depth = 0): string {
  return depth > 8 ? v : v.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\))*[^()]*))?\)/g, (_, k: string, fb?: string) => sub(vars[k] ?? ROOT_VARS[k] ?? fb ?? '', vars, depth + 1));
}
function colorOf(v: string): string | null {
  const x = v.trim().toLowerCase();
  if (x in NAMED) return NAMED[x]!;
  if (/^#[0-9a-f]{3,8}$/.test(x)) return x.toUpperCase();
  const m = x.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/);
  if (m) return `rgba(${+m[1]!},${+m[2]!},${+m[3]!},${m[4] === undefined ? 1 : m[4].endsWith('%') ? +m[4].slice(0, -1) / 100 : +m[4]})`;
  return null;
}
const firstColor = (v: string) => { for (const p of v.split(/\s+(?![^(]*\))/)) { const c = colorOf(p); if (c) return c; } return null; };
/** The box and text styles of the declarations kept as written, with the custom properties in force at this element. */
export function rawStyles(raw: Record<string, string>, vars: Record<string, string>): { v: ViewStyle; t: TextStyle } {
  const v: Record<string, unknown> = {}; const t: Record<string, unknown> = {};
  for (const [p, val] of Object.entries(raw)) {
    const s = sub(val, vars);
    if (p === 'color') { const c = firstColor(s); if (c) t.color = c; }
    else if (p === 'background' || p === 'background-color') { const c = firstColor(s); if (c) v.backgroundColor = c; }
    else if (p === 'border-color') { const c = firstColor(s); if (c) v.borderColor = c; }
    else { const side = p === 'border' ? '' : p.slice(7, 8).toUpperCase() + p.slice(8); const c = firstColor(s); if (c) v[`border${side}Color`] = c; const w = s.match(/(^|\s)([\d.]+)px/); if (w) v[`border${side}Width`] = +w[2]!; }
  }
  return { v: v as ViewStyle, t: t as TextStyle };
}

/** Text: a line height given as a factor becomes points at the size in force. */
export function textOut(...parts: Array<TextStyle | undefined>): TextStyle {
  const o: Record<string, unknown> = {};
  for (const p of parts) {
    if (!p) continue;
    const q = p as Record<string, unknown>;
    // CSS passes a plain line-height down as a factor: a child that sets only its size keeps the parent's factor, not its
    // points (a 14 px label under a 16 px, 1.6 body got 25.6 px lines, the tall To do tiles)
    const ratio = typeof o.lineHeight === 'number' && typeof o.fontSize === 'number' && o.$lh === undefined ? (o.lineHeight as number) / (o.fontSize as number) : undefined;
    own(o, q);
    if (ratio && typeof q.fontSize === 'number' && q.lineHeight === undefined && q.$lh === undefined) o.lineHeight = Math.round((q.fontSize as number) * ratio);
  }
  if (typeof o.$lh === 'number') { const fs = typeof o.fontSize === 'number' ? o.fontSize : 16; o.lineHeight = Math.round(fs * (o.$lh as number)); delete o.$lh; }
  else if (typeof o.fontSize === 'number' && typeof o.lineHeight === 'number' && o.lineHeight < o.fontSize) o.lineHeight = Math.round(o.fontSize * 1.25);
  return o as TextStyle;
}
/** What a heading takes from its parents: colour and alignment, never their size or weight (headings set their own). */
export const headingInherit = (t: TextStyle): TextStyle => { const { fontSize: _a, lineHeight: _b, fontFamily: _c, ...rest } = t as TextStyle & { $lh?: number }; delete (rest as { $lh?: number }).$lh; return rest; };

/** The drawing scope: the ancestors of the element being drawn, the text style they pass down, and whether it sits in a row. */
export type Scope = { chain: Comp[]; text: TextStyle; parentText: TextStyle; row: boolean; container?: boolean; even?: boolean; vars?: Record<string, string>; cell?: boolean; fixedH?: boolean; /** a row that centres its parts */ mid?: boolean; /** what is inside keeps this much space between its parts (a page, a .stack, a spaced column): a part's own margins are not added to it */ gap?: number; /** a link that stands alone takes its own height here (a head, a row card) */ tight?: boolean; /** this element stands in such a box */ inSpaced?: boolean };
export const ScopeCtx = createContext<Scope>({ chain: EMPTY, text: {}, parentText: {}, row: false });
export const useScope = () => useContext(ScopeCtx);
