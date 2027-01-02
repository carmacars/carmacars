import { useReducedMotion } from '@/ui/motion';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, type LayoutChangeEvent, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import type { SNode } from '../../shared.ts';
import { TOUCH, btn, color, font, radius, space, textSize, type, tapRoom } from '@/theme';
import { Badge, Button, Check, Chip, FlatCards, Glow, Notice, Small, Wrap, SegTabs } from '@/ui/kit';
import { useLayout, useWindow } from '@/ui/layout';
import { classes, clientFor, textOf, type ScreenCtx } from './registry';
import { FadeRow, FocusItem } from '@/ui/fade-row';
import { FloatRoom } from './overlay';
import { SLICE2_CLIENTS } from '@/ui/clients';
import { BULK_FORM, LeadPick } from '@/ui/clients/leads';
import { FormCtx as AreaForm, Picker, ScreenCtx as AreaScreen } from '@/ui/clients/common/parts';
import { keep } from '@/logic/keep';
import { Tip } from '@/ui/clients/common/info-tip';
import { SLICE5_CLIENTS } from '@/ui/clients/slice5';
import { SLICE3_CLIENTS } from '@/ui/clients/slice3';
import { Part } from '@/ui/problem';
import { useCarKeeps } from '@/ui/clients/common/car-filter';
import type { ClientComp } from '@/ui/clients/types';
import Svg, { Circle, Ellipse, G, Line, Path, Polygon, Polyline, Rect, Text as SvgText, TSpan } from 'react-native-svg';
import { sortItems, type SortValues } from '@/ui/clients/common/rules';
import { useSortOf, type SortOf } from './sorts';
import { rowLook, useButtonPlace, useOnDark, isSecond } from './place';
import { GLOW, RED_PANEL } from './app-skin';
import { formQuery, formStart, tickKey, withValue } from '@/logic/get-form';
import { AnchorCtx, useAnchor } from './anchors';
import { usePortalAct } from '@/api/portal';
import { useApp } from '@/app-state';
import { Icon as KitIcon } from '@/ui/icons';
import { useRoute } from 'expo-router';
import { InBar } from '@/ui/clients/common/act';
import { useBarAct, useHead, type BarItem } from '@/ui/head';
import { lookOf } from '@/logic/bar-look';
import { NamedCtx } from './named';
import { SYSTEM_BAR } from '@/ui/system-bar';
import { cssWidthFor, gridChanges, headingInherit, inlineCss, matchCss, passText, rawStyles, ScopeCtx, setCssWidth, textOut, useScope, type Comp, type Match } from './css';

/** Counterparts kept by area (src/ui/clients, the Admin slices), next to the ones registered here. */
const AREA_CLIENTS: Record<string, ClientComp> = { ...SLICE2_CLIENTS, ...SLICE3_CLIENTS, ...SLICE5_CLIENTS };

// REQ-842: draws a portal page of the website from its own tree (ScreenDoc nodes). HTML elements are drawn by their tag
// and the design kit's classes (the same names as web/src/styles: adm-head, pt-card, adm-tiles, adm-kv, adm-filters, adm-b,
// btn); tables become one card per row with each column's label; GET forms (search, filters) open the page with their
// fields as the query. Client components are drawn by their registered counterparts (registry.ts). Layout only adapts
// to the phone: every word, label, link and button of the page is drawn.

const Ctx = createContext<ScreenCtx | null>(null);
export const useScreen = (): ScreenCtx => { const c = useContext(Ctx); if (!c) throw new Error('ScreenProvider is missing'); return c; };
export function ScreenProvider({ ctx, children }: { ctx: ScreenCtx; children: ReactNode }) { return <Ctx.Provider value={ctx}>{children}</Ctx.Provider>; }

const INLINE = new Set(['span', 'strong', 'b', 'em', 'i', 'small', 'code', 'time', 'abbr', 'a', 'label', 'sup', 'sub', 'br', 'mark', 's', 'u', 'kbd', 'data', 'q', 'cite', 'bdi', 'wbr']);
const SKIP = new Set(['script', 'style', 'template', 'iframe', 'canvas', 'video', 'audio', 'source', 'option', 'datalist', 'colgroup', 'col']);
const hidden = (n: SNode) => { const c = classes(n); return c.includes('vh') || c.includes('sr-only') || c.includes('visually-hidden') || c.includes('print-only'); };

/** A legend's coloured square: an empty <i>. */
const isSwatch = (n: SNode) => n.t === 'el' && n.tag === 'i' && !n.kids.length;
const STACK_TAGS = new Set(['div', 'section', 'article', 'li', 'aside', 'header', 'footer', 'main', 'nav', 'figure', 'cc-page']);
/** What an element looks like: the site's CSS for it, then the style the page wrote on it (REQ-1322: the bars of a meter,
 *  a chart's swatches), then the space a page or a .stack keeps between its parts (the site's `.stack > * + *`, which no
 *  rule of the app can hold). `own` is what came on top of the CSS. */
function look(n: Extract<SNode, { t: 'el' }>, chain: Comp[]): Match & { own?: ViewStyle; gap?: number } {
  const cls = classes(n);
  const m0 = matchCss(n.tag, cls, chain);
  // the site's rule under its own top menu: here the app's bar is above, and the line would cross the large title
  const m1 = cls.includes('adm') ? { ...m0, v: { ...m0.v, borderTopWidth: 0 } } : m0;
  // a notice whose words and links are one sentence is one paragraph (as a grid, each piece stood on a line of its own)
  const m = cls.includes('alert') && n.kids.length > 1 && n.kids.some((k) => k.t === 'text' && k.v.trim()) && n.kids.every(isInline) ? { ...m1, h: { ...m1.h, grid: false, flex: false } } : m1;
  const mine = inlineCss(n.a?.style);
  const flows = !m.h.flex && !m.h.grid && !mine?.h.flex && !mine?.h.grid;
  // (a table's scroll box holds one part, whose own margin goes too)
  const spaced = (n.tag === 'cc-page' || cls.includes('adm-scroll') || (cls.includes('stack') && STACK_TAGS.has(n.tag))) && flows;
  const legend = flows && !spaced && n.kids.some(isSwatch);
  // a column of parts the site spaces itself (.adm__main, .va-home) keeps its own space too: a part's margin is not added to it
  const h0 = { ...m.h, ...mine?.h }; const v0 = { ...m.v, ...mine?.v };
  const column = !spaced && !h0.autocol && !h0.tracks && ((h0.grid && (h0.cols ?? 1) <= 1) || (h0.flex && v0.flexDirection === 'column'));
  const gap = spaced ? space.lg : column && typeof v0.rowGap === 'number' && v0.rowGap >= space.md ? v0.rowGap : undefined;
  if (!mine && !spaced && !legend) return gap ? { ...m, gap } : m;
  const own: ViewStyle = { ...(spaced ? { rowGap: space.lg, columnGap: space.lg } : {}), ...(legend ? { flexDirection: 'row', alignItems: 'center', columnGap: 4 } : {}), ...mine?.v };
  // a progress bar's fill: the site scales it by its share (--p)
  const p = Number(mine?.set['--p']);
  if (cls.includes('ck-progress__fill') && Number.isFinite(p)) Object.assign(own, { width: `${Math.min(1, Math.max(0, p)) * 100}%`, height: '100%' });
  const h = { ...m.h, ...mine?.h, ...(legend ? { flex: true } : {}) };
  return { ...m, v: { ...m.v, ...own }, h, set: { ...m.set, ...mine?.set }, hide: m.hide || own.display === 'none', own, gap };
}

/** True when a node is drawn inside a line of text. */
export function isInline(n: SNode): boolean {
  if (n.t === 'text') return true;
  if (isSwatch(n)) return false;
  if (n.t === 'el') return INLINE.has(n.tag) && !isButton(n) && !n.kids.some((k) => !isInline(k));
  // the site's Link inside a span is an <a> there too (REQ-1039: "Send an offer" in a practice row stayed a 20 px line)
  if (LINK_IDS.has(n.c)) return isInline(asHost(n));
  const c = clientFor(n.c);
  return !!c?.inline?.(n.p, n.kids);
}
const isButton = (n: SNode) => classes(n).some((c) => c === 'btn' || c.startsWith('btn--'));

/** The site's Link component is an <a> in the page: drawn as one, so the site's CSS, buttons and boxes apply to it. */
const LINK_IDS = new Set(['components/Link.tsx#default']);
export function asHost(n: SNode): SNode {
  if (n.t !== 'c' || !LINK_IDS.has(n.c)) return n;
  const a: Record<string, string | number | boolean> = {};
  for (const k of ['href', 'className', 'id', 'title', 'aria-label', 'data-testid', 'aria-current'] as const) { const x = n.p[k]; if (typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean') a[k] = x; }
  return { t: 'el', tag: 'a', a, kids: n.kids ?? [] } as SNode;
}

/** Several nodes: runs of inline nodes become one paragraph; blocks are drawn in turn. */
export function Nodes({ nodes, text, inText }: { nodes: SNode[] | undefined; text?: TextStyle; inText?: boolean }) {
  const scope = useScope();
  const ctx = useScreen();
  const out: ReactNode[] = [];
  let run: SNode[] = [];
  // the line box of a lone inline element is its own (a 13 px label with line-height 1.2 sat in 25 px body lines)
  const lone = (r: SNode[]): TextStyle => { const e = r.filter((n) => n.t !== 'text' || n.v.trim()); const n = e[0]; return e.length === 1 && n?.t === 'el' ? textOut(type.body, text ?? scope.text, matchCss(n.tag, classes(n), scope.chain).t) : textOut(type.body, text ?? scope.text); };
  // REQ-1039: a link that stands alone on its line (a car's name in a list, "My hours", a footer link) gets the whole
  // 44 pt line as its tap area (Apple's smallest target); a link inside a sentence stays part of the sentence
  // (several links with only separators between them, "Townhall Wed 6:30 p.m. · Call", become a row of such links)
  // a link is the site's <a> or its Link component (a client node with an href)
  const hrefOf = (n: SNode): string | null => (n.t === 'el' && n.tag === 'a' && typeof n.a?.href === 'string' ? n.a.href : n.t === 'c' && typeof (n.p as Record<string, unknown>)?.href === 'string' ? String((n.p as Record<string, unknown>).href) : null);
  const isLink = (n: SNode) => hrefOf(n) !== null;
  // a filled chip before or after some words is a pill beside them (a Text cannot round its corners)
  const pill = (n: SNode) => n.t === 'el' && !['code', 'mark', 'kbd', 'a'].includes(n.tag) && !!textOf(n.kids) && !!fillOf(look(n, scope.chain));
  // a span of no style of its own around a chip and its words is opened, so the chip in it is seen
  const loosen = (ns: SNode[]): SNode[] => ns.flatMap((n) => (n.t === 'el' && n.tag === 'span' && !classes(n).length && !n.a?.style && loosen(n.kids).some(pill) ? loosen(n.kids) : [n]));
  const para = (r00: SNode[], key: string): ReactNode => {
    const r0 = inText ? r00 : loosen(r00);
    const e = r0.filter((n) => n.t !== 'text' || n.v.trim());
    // the blanks the page leaves around a line are not drawn (a link's own line began with one)
    const r = r0.slice(r0.indexOf(e[0]!), r0.lastIndexOf(e[e.length - 1]!) + 1);
    if (!inText && r[0]?.t === 'text' && /^\s/.test(r[0].v)) r[0] = { ...r[0], v: r[0].v.trimStart() };
    if (!inText && (pill(e[0]!) || pill(e[e.length - 1]!))) {
      const parts: ReactNode[] = []; let words: SNode[] = [];
      const say = () => { if (words.some((n) => n.t !== 'text' || n.v.trim())) parts.push(para(words, `w${parts.length}`)); words = []; };
      for (const n of r) { if (pill(n)) { say(); parts.push(<Pill key={`p${parts.length}`} n={n as Extract<SNode, { t: 'el' }>} />); } else words.push(n); }
      say();
      return <View key={key} style={[s.pillRow, (text ?? scope.text)?.textAlign === 'right' && { justifyContent: 'flex-end' }, scope.row && !(parts.length === 1 && textOf(r).trim().length <= 12) ? s.shrink : null]}>{parts}</View>;
    }
    const links = e.filter(isLink);
    if (links.length > 1 && e.every((n) => isLink(n) || (n.t === 'text' && !/[\p{L}\p{N}]/u.test(n.v)))) {
      return <View key={key} style={[s.linkRow, scope.row ? s.shrink : null]}>{links.map((l, i) => para([l], `${key}-${i}`))}</View>;
    }
    // a line that opens with its only link ("Send an offer" then a Required badge and "· no mistakes", Academy practice
    // runs) is tapped as a whole too, through any one wrapping span
    const deep = (ns: SNode[]): SNode[] => ns.flatMap((n) => (isLink(n) ? [n] : n.t !== 'text' ? deep(n.kids ?? []) : []));
    let lead: SNode | undefined = e[0];
    while (lead && lead.t !== 'text' && !isLink(lead)) lead = (lead.kids ?? []).find((n) => n.t !== 'text' || n.v.trim());
    const only = deep(e);
    const flat = lead ? [lead] : [];
    const a = e.length === 1 && isLink(e[0]!) ? e[0]! : only.length === 1 && flat[0] === only[0] ? only[0]! : null;
    const said = textOf(r);
    // a link inside a sentence is underlined, as on the website; a link that stands alone is not
    const beside = (ns: SNode[]): string => ns.map((n) => (n.t === 'text' ? n.v : isLink(n) ? '' : beside(n.kids ?? []))).join('');
    const sentence = !a && only.length > 0 && /\p{L}{2}/u.test(beside(r));
    // a short word beside other parts of a row keeps its width ("Paid" broke into "Pai" and "d"); a figure of a tile
    // stays on one line, a little smaller when it has to be
    const word = stays(said);
    const figure = said.length <= 16 && isFigure(e, scope.chain);
    const txt = <Text key={a ? undefined : key} style={[lone(r), a ? s.plain : null, scope.row && !word ? s.shrink : null]} {...(figure ? { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.6 } : {})}><SentenceCtx.Provider value={sentence}><Inlines nodes={r} /></SentenceCtx.Provider></Text>;
    return a ? <Pressable key={key} accessibilityRole="link" onPress={() => ctx.open(hrefOf(a)!)} style={[scope.tight ? s.tightLink : s.loneLink, scope.row ? s.shrink : null]}>{txt}</Pressable> : txt;
  };
  const flush = () => {
    if (scope.container && !inText) { run.forEach((n, i) => { if (n.t !== 'text' || n.v.trim()) out.push(para([n], `c${out.length}-${i}`)); }); run = []; return; }
    if (inText) { if (run.length) out.push(<Inlines key={`i${out.length}`} nodes={run} />); }
    else if (run.some((n) => n.t !== 'text' || n.v.trim())) out.push(para(run, `t${out.length}`));
    run = [];
  };
  const list = nodes ?? [];
  for (let i = 0; i < list.length; i++) {
    const n = asHost(list[i]!);
    if (n.t !== 'text' && (hidden(n) || (n.t === 'el' && SKIP.has(n.tag)))) continue;
    // a span the site's CSS makes a box (display block, flex or grid) is drawn as one
    if (n.t === 'el' && n.tag === 'svg') { flush(); out.push(<Icon key={`s${out.length}`} n={n} />); continue; }
    const boxy = n.t === 'el' && (() => { const m = look(n, scope.chain); return m.hide || m.h.block || m.h.flex || m.h.grid || m.v.position === 'absolute' || (!n.kids.length && m.v.width !== undefined && (m.v.height !== undefined || !!inlineCss(n.a?.style))); })();
    // the "i" beside a word sits beside it (it stood alone on the next line): the word is the tip's label
    if (n.t === 'c' && n.c === INFO_TIP && !inText && !scope.container && run.some((x) => x.t !== 'text' || x.v.trim())) {
      // (in the middle of a sentence it goes to the sentence's end)
      for (let x = list[i + 1]; x && isInline(x) && !(x.t === 'el' && look(x, scope.chain).h.block); x = list[i + 1]) { run.push(x); i++; }
      const label = para(run, 'l'); run = [];
      out.push(<Tip key={`q${out.length}`} text={str(n.p.text)} k={str(n.p.k)} topic={str(n.p.topic)} label={str(n.p.label)} testID={str(n.p.testId)}><View style={s.shrink}>{label}</View></Tip>);
      continue;
    }
    if (isInline(n) && !boxy) { run.push(n); if (scope.container && !inText) flush(); }
    else { flush(); out.push(<Block key={`b${out.length}`} n={n} />); }
  }
  flush();
  return <>{out}</>;
}

// The site's count-up (components/Effects.tsx countUp, data-count): the first number of the part counts up from zero in
// 300 ms when it appears, ending on the exact text; never with Reduce Motion.
const CountCtx = createContext<{ node: SNode | null } | null>(null);
function CountText({ v }: { v: string }) {
  const reduce = useReducedMotion();
  const m = v.match(/\d[\d,]*(\.\d+)?/);
  const target = m ? Number(m[0].replace(/,/g, '')) : 0;
  const [shown, setShown] = useState(reduce || !m || !target ? v : v.replace(m[0], '0'));
  const raf = useRef(0);
  useEffect(() => {
    if (reduce || !m || !Number.isFinite(target) || !target) { setShown(v); return; }
    const dec = m[1] ? m[1].length - 1 : 0; const grouped = m[0].includes(',');
    const fmt = (x: number) => (grouped ? x.toLocaleString('en-CA', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : x.toFixed(dec));
    const t0 = Date.now();
    const step = () => { const p = Math.min(1, (Date.now() - t0) / 300); const e = 1 - Math.pow(1 - p, 3); setShown(p < 1 ? v.replace(m[0], fmt(target * e)) : v); if (p < 1) raf.current = requestAnimationFrame(step); };
    raf.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf.current);
  }, [v]); // eslint-disable-line react-hooks/exhaustive-deps
  return <>{shown}</>;
}

const INFO_TIP = 'components/InfoTip.tsx#InfoTip';
const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
/** The big number of a stat tile. */
const FIGURES = ['adm-tile__v', 'pu-stat__value', 'adm-board__count'];
const isFigure = (e: SNode[], chain: Comp[]) => (e.length === 1 && classes(e[0]!).some((c) => FIGURES.includes(c))) || !!chain[chain.length - 1]?.cls.some((c) => FIGURES.includes(c));
/** The parts of one line of text. A part the site draws as a block (a small line under a name) starts a new line; a
 *  small word after others stands off them, as its margin does on the site. */
function Inlines({ nodes }: { nodes: SNode[] }) {
  const scope = useScope();
  const block = (n: SNode | undefined) => { if (n?.t !== 'el' || n.tag === 'br') return false; const m = look(n, scope.chain); return !!m.h.block && !m.hide; };
  let said = false, open = false;
  return <>{nodes.map((n0, i) => {
    const n = asHost(n0);
    if (n.t !== 'text' && hidden(n)) return null;
    const small = n.t === 'el' && (n.tag === 'small' || classes(n).some((c) => c === 'adm-flag' || c === 'pt__count'));
    const lead = !said ? null : block(n) || block(nodes[i - 1]) ? '\n' : small && !open ? ' ' : null;
    if (textOf([n]) || n.t === 'c') said = true;
    open = n.t === 'text' && /\s$/.test(n.v);
    return <Inline key={i} n={n0} lead={lead} />;
  })}</>;
}

const SentenceCtx = createContext(false);

function Inline({ n: n0, lead = null }: { n: SNode; lead?: string | null }) {
  const ctx = useScreen();
  const count = useContext(CountCtx);
  const n = asHost(n0);
  if (n.t === 'text') {
    if (count && /\d/.test(n.v) && (count.node ?? (count.node = n0)) === n0) return <CountText v={n.v} />;
    return <>{lead}{keep(n.v)}</>;
  }
  if (n.t === 'c') { const C = clientFor(n.c)!; return <Part key={n.c} id={n.c} inline><C p={n.p} kids={n.kids} ctx={ctx} /></Part>; }
  if (n.tag === 'br') return <>{'\n'}</>;
  return <>{lead}<InlineEl n={n} /></>;
}

function InlineEl({ n }: { n: Extract<SNode, { t: 'el' }> }) {
  const ctx = useScreen();
  const scope = useScope();
  const dark = useOnDark();
  const sentence = useContext(SentenceCtx);
  const m = look(n, scope.chain);
  if (m.hide) return null;
  const st = [inlineStyle(n), textOut(m.t)];
  if (n.tag === 'a' && typeof n.a?.href === 'string') {
    const href = n.a.href;
    const line = !dark && (sentence || /\blink\b/.test(String(n.a.className ?? '')));
    return <Text accessibilityRole="link" style={[inlineStyle(n), dark ? null : s.link, textOut(m.t), line ? s.linkLine : dark && sentence ? null : s.plain]} onPress={() => ctx.open(href)}><Inlines nodes={n.kids} /></Text>;
  }
  // a chip keeps its colour in a line too: its white words stood on the card's white ("Coverage: not chosen yet", staff booking)
  const fill = fillOf(m);
  if (fill) return <Text style={[st, { backgroundColor: fill }]}>{'\u00A0'}<Inlines nodes={n.kids} />{'\u00A0'}</Text>;
  return <Text style={st}><Inlines nodes={n.kids} /></Text>;
}

const fillOf = (m: Match): string | undefined => (typeof m.v.backgroundColor === 'string' && m.v.backgroundColor !== 'transparent' && !m.hide ? m.v.backgroundColor : undefined);
/** A filled chip beside words, in the colours its CSS gives it. */
function Pill({ n }: { n: Extract<SNode, { t: 'el' }> }) {
  const m = look(n, useScope().chain);
  return <View style={[s.pill, { backgroundColor: fillOf(m) }]}><Text style={[{ fontSize: textSize['2xs'], fontFamily: font.semi, color: color.ink }, textOut(m.t)]}>{keep(textOf(n.kids))}</Text></View>;
}

function inlineStyle(n: SNode): TextStyle {
  const c = classes(n);
  const st: { -readonly [K in keyof TextStyle]: TextStyle[K] } = {};
  if (n.t === 'el' && (n.tag === 'strong' || n.tag === 'b')) st.fontFamily = font.semi;
  if (n.t === 'el' && (n.tag === 'em' || n.tag === 'i')) st.fontStyle = 'italic';
  if (n.t === 'el' && (n.tag === 'small' || c.includes('small'))) Object.assign(st, { fontSize: type.small.fontSize });
  if (n.t === 'el' && n.tag === 'code') st.fontFamily = font.mono;
  if (c.includes('muted')) st.color = color.muted;
  if (c.includes('adm-late') || c.includes('error') || c.includes('is-bad')) st.color = color.red;
  if (c.includes('adm-b')) return { ...st, fontFamily: font.semi };
  return st;
}

/** One block element: its CSS from the site matched in its place, passed down as the scope of what is inside it. */
function Block({ n }: { n: SNode }) {
  const parent = useScope();
  const el = n.t === 'el' ? n : null;
  const cls = el ? classes(el) : [];
  const m0 = useMemo(() => (el ? look(el, parent.chain) : null), [el, parent.chain]);
  // custom properties set here (and above) give the colours of declarations that read them
  const vars = useMemo(() => (m0 && Object.keys(m0.set).length ? { ...parent.vars, ...m0.set } : parent.vars ?? {}), [m0, parent.vars]);
  const m = useMemo(() => {
    if (!m0) return m0;
    const r = Object.keys(m0.raw).length ? rawStyles(m0.raw, vars) : null;
    const v: { -readonly [K in keyof ViewStyle]: ViewStyle[K] } = { ...m0.v, ...r?.v, ...m0.own };
    // a part of a page or a .stack stands off the next one by that box's own space, never by both (as margins collapse)
    const gap = parent.gap;
    if (gap && typeof v.marginBottom === 'number') v.marginBottom = Math.max(0, v.marginBottom - gap);
    if (gap && typeof v.marginTop === 'number' && v.marginTop > 0) v.marginTop = Math.max(0, v.marginTop - gap);
    // a card's title stands closer to what it names than two parts of the card do
    if (gap && cls.includes('pt-card__head')) v.marginBottom = -4;
    // a pill in the middle of words is as wide as its words, as on the site (it filled the card: "Request to book", "Lead")
    if (el && INLINE.has(el.tag) && !parent.container && Number(v.borderRadius) >= 50 && v.alignSelf === undefined && v.width === undefined) v.alignSelf = 'flex-start';
    // a share of a row counts only in a row (in a column it would be a height)
    if (m0.own?.flexBasis !== undefined && !parent.row) { delete v.flexBasis; delete v.flexGrow; delete v.flexShrink; }
    // as a width, not a basis: the phone works a basis in % out once and keeps it when the row gets another width (an iPhone Duo
    // that is opened, a phone that is turned), a width every time. check-app.mjs asks the same of every style
    if (typeof v.flexBasis === 'string' && v.width === undefined) { v.width = v.flexBasis; delete v.flexBasis; }
    return { ...m0, v, t: r ? { ...m0.t, ...r.t } : m0.t };
  }, [m0, vars, parent.gap, parent.row, parent.container]); // eslint-disable-line react-hooks/exhaustive-deps
  const scope = useMemo(() => (el && m ? { vars, chain: [...parent.chain, { tag: el.tag, cls }], text: { ...passText(parent.text, m.t), ...(el.tag === 'a' ? s.plain : {}) }, tight: parent.tight || cls.some((c) => TIGHT.includes(c)), parentText: parent.text, row: m.v.flexDirection === 'row', mid: m.v.flexDirection === 'row' && m.v.alignItems === 'center', fixedH: typeof m.v.height === 'number', container: !!(m.h.flex || m.h.grid), even: !!(m.h.grid && m.h.autocol), cell: !!(parent.cell && m.h.grid && (m.h.cols ?? 1) <= 1 && !m.h.tracks && el.kids.filter((k) => k.t !== 'text' || k.v.trim()).length === 1), gap: m0?.gap, inSpaced: !!parent.gap } : parent.gap ? { ...parent, gap: undefined, inSpaced: true } : parent), [parent, el, m, m0, vars]);
  const counted = useMemo(() => (el && el.a?.['data-count'] !== undefined ? { node: null as SNode | null } : null), [el]);
  const ctx = useScreen();
  const named = useContext(NamedCtx);
  if (m?.hide) return null;
  if (named && el?.tag === 'h1' && textOf(el.kids).trim().startsWith(named)) return null;
  // the title bar names the page: its own first heading with the same words goes (a person's name stays)
  if (el?.tag === 'h1' && sameTitle(textOf(el.kids), ctx.title)) return null;
  // and a page head with nothing else in it leaves no empty space
  if (el && cls.some((c) => PAGE_HEADS.includes(c)) && bare(el, parent.chain, ctx.title)) return null;
  // CSS resolves a percentage height (or min-height) against a parent of no set height as auto; Yoga resolves it against the scroll
  // view and drew the To do tiles thousands of points tall and blank (the owner Dec 12 19:24Z). Kept only where the parent
  // has a fixed height (a bar's fill) or the part is placed absolutely.
  const pct = (x: unknown) => typeof x === 'string' && x.endsWith('%');
  const loose = !!m && !parent.fixedH && m.v.position !== 'absolute' && (pct(m.v.height) || pct(m.v.minHeight));
  const mh = loose ? { ...m, v: { ...m.v, ...(pct(m.v.height) ? { height: undefined } : {}), ...(pct(m.v.minHeight) ? { minHeight: undefined } : {}) } } : m;
  const body = <ScopeCtx.Provider value={scope}><BlockInner n={n} m={mh} inRow={parent.row} mid={parent.mid} even={!!parent.even} cell={!!parent.cell} /></ScopeCtx.Provider>;
  const inner = counted ? <CountCtx.Provider value={counted}>{body}</CountCtx.Provider> : body;
  // a part with an id is where the page's #id links jump to (a Finance tile's "#deposits-back"), as on the site
  const id = el && typeof el.a?.id === 'string' && el.a.id ? el.a.id : null;
  // a card's heading holds the id inside its head row: a mark beside it, which takes no room there
  if (id && parent.row) return /^h[1-6]$/.test(el!.tag) ? <><AnchorPart id={id} mark />{inner}</> : inner;
  return id ? <AnchorPart id={id}>{inner}</AnchorPart> : inner;
}
const sameTitle = (h: string, title: string | undefined) => { const a = h.toLowerCase(), b = (title ?? '').toLowerCase(); return !!a && !!b && (b.includes(a) || a.startsWith(`${b},`)); };
/** Where a link that stands alone takes its own height, not a 44 pt line (its tap area still reaches 12 pt around it). */
const TIGHT = ['adm-head', 'ui-head', 'pt-card__head', 'mt-car__head'];
const PAGE_HEADS = ['adm-head', 'ui-head', 'bk-head', 'fp-hello', 'fd-home'];
/** True when nothing of a node is drawn: its words are the title bar's, or the app's look leaves them out. */
function bare(n: SNode, chain: Comp[], title: string | undefined): boolean {
  if (n.t === 'text') return !n.v.trim();
  if (n.t === 'c') return false;
  if (hidden(n) || look(n, chain).hide || (n.tag === 'h1' && sameTitle(textOf(n.kids), title))) return true;
  if (['svg', 'img', 'input', 'select', 'textarea', 'button'].includes(n.tag)) return false;
  const inside = [...chain, { tag: n.tag, cls: classes(n) }];
  return n.kids.every((k) => bare(k, inside, title));
}
function AnchorPart({ id, mark, children }: { id: string; mark?: boolean; children?: ReactNode }) {
  const ref = useAnchor(id);
  return <View ref={ref} collapsable={false} style={mark ? s.anchorMark : null}>{children}</View>;
}

function BlockInner({ n, m, inRow, mid, even, cell }: { mid?: boolean; n: SNode; m: (Match & { own?: ViewStyle }) | null; inRow: boolean; even: boolean; cell: boolean }) {
  const ctx = useScreen();
  const scope = useScope();
  if (n.t === 'text') return null;
  if (n.t === 'c') {
    // the site's own filter form (dates, methods, reports): a GET form here too, or its button has nothing to send
    if (n.c === 'components/GetForm.tsx#GetForm') return <GetForm n={{ t: 'el', tag: 'form', a: n.p as Record<string, never>, kids: n.kids ?? [] }} />;
    // the More menu of a record's page: closed until it is pressed, as on the site (REQ-1516: its rows stood open on the page)
    if (n.c === 'features/admin/MoreBox.tsx#MoreBox') return <Block n={{ t: 'el', tag: 'details', a: { className: 'adm-more' } as never, kids: n.kids ?? [] }} />;
    const C = clientFor(n.c);
    // a white card of a native part on the grey page is flat, as the page's own cards beside it are
    const flat = !scope.chain.some((x) => x.cls.some((k) => k === 'pt-card' || k === 'adm-card' || k === 'fd-card'));
    if (C) return <Part key={n.c} id={n.c}><FlatCards value={flat}><C p={n.p} kids={n.kids} ctx={ctx} /></FlatCards></Part>;
    // the area maps of the Admin slices (src/ui/clients): children arrive already drawn
    const A = AREA_CLIENTS[n.c];
    // REQ-1281: an element, never a call: called, its hooks belonged to the place on the page, so a tab or filter that put
    // another part in that place changed the number of hooks and closed the app
    if (A) return <AreaScreen.Provider value={ctx}><Part key={n.c} id={n.c}><FlatCards value={flat}><A p={drawProps(n.p) as Record<string, unknown>} kids={n.kids?.length ? <Nodes nodes={n.kids} /> : undefined} ctx={ctx} /></FlatCards></Part></AreaScreen.Provider>;
    return <Missing id={n.c} kids={n.kids} />;
  }
  const c = classes(n);
  const tag = n.tag;
  // a page's own actions: one row that scrolls sideways, never three rows of buttons (REQ-998 design pass: Cars had six)
  // a search box of that row takes the page's width on a line of its own; one lone button needs no scrolling row
  if (c.some((x) => ACTION_ROWS.includes(x))) {
    const parts = n.kids.filter((k) => k.t !== 'text' || k.v.trim());
    const forms = parts.filter(isSearch); const acts = parts.filter((k) => !isSearch(k));
    return <>{forms.length ? <HeadForms forms={forms} /> : null}{c.includes('adm-head__actions') || c.includes('bk-head__acts') ? <HeadActs acts={acts} /> : <Acts acts={acts} />}</>;
  }
  // a grid cell fills its row's height, as CSS grid stretches it (the To do tiles stood at uneven heights)
  // a flex item shrinks to its row as CSS's flex-shrink: 1 does, class or no class (Dec 12: the Bookings head's
  // unclassed <div> took its lead's full width and ran the words off the screen)
  // (an empty part of a set width, a swatch or a dot, keeps it)
  const fit = [inRow && !(n.kids.length === 0 && typeof m?.v.width === 'number') && !stays(textOf(n.kids).trim(), true) ? s.shrink : null, even ? s.even : null, cell ? s.gridCell : null];
  const css = m && m.any ? [m.v, ...fit] : m?.own ? [...boxStyle(c), scope.inSpaced ? s.noGap : null, m.v, ...fit] : null;
  const tick = tag === 'label' ? n.kids.find((k) => k.t === 'el' && k.tag === 'input' && (k.a?.type === 'checkbox' || k.a?.type === 'radio')) : undefined;
  if (tick) return <Tick input={tick} label={textOf(n.kids).trim()} />;
  if (isButton(n)) return <HostButton n={n} m={m} inRow={inRow} mid={mid} even={even} />;
  if (c.includes('adm-b')) return <Badge label={textOf(n.kids)} tone={c.includes('adm-b--red') ? 'red' : c.includes('adm-b--light') || c.includes('adm-b--grey') || c.includes('adm-b--wait') ? 'muted' : 'dark'} mid={mid} />;
  if (tag !== 'form' && (c.includes('adm-filters') || c.includes('adm-tabs') || c.includes('bk-tabs') || c.includes('lf__chips') || c.includes('pt-tabs') || c.includes('ui-tabs') || c.includes('ph-tabs') || c.includes('vs-tabs--top'))) return <Chips n={n} />;
  if (tag === 'table') return <TableCards n={n} />;
  if (c.includes('pu-ring')) return <Ring n={n} />;
  // a list or term list the site lays out itself (a grid, a row, no bullets) is drawn as those boxes, as on the site
  const laidOut = !!m && (m.h.nolist || m.h.grid || m.h.flex);
  // (facts and figures the site sets in two equal columns are label and value here: a long email broke inside its word;
  // sums of money keep the site's own columns)
  if (tag === 'dl' && (!laidOut || (c.includes('pt-dl') && !c.includes('pt-dl--money') && !scope.chain.some((x) => x.cls.includes('ow-estimate')) && pairsOnly(n)))) return <Kv n={n} />;
  // numbered steps the site only stacks (the accident card) keep their numbers
  const steps = tag === 'ol' && !c.length && !!m && !m.h.grid && !m.h.nolist && m.v.flexDirection === 'column';
  if ((tag === 'ul' || tag === 'ol') && (!laidOut || steps || c.includes('rw-rules'))) return <List n={n} ordered={tag === 'ol'} />;
  if (tag === 'details') return <Details n={n} />;
  if (tag === 'img') return <Img n={n} />;
  if (tag === 'progress') {
    const max = Number(n.a?.max) || 1; const share = Math.min(1, Math.max(0, (Number(n.a?.value) || 0) / max));
    return <View accessibilityRole="progressbar" accessibilityLabel={String(n.a?.['aria-label'] ?? '')} style={[css, s.track]}><View style={{ height: 6, borderRadius: 3, backgroundColor: color.red, width: `${share * 100}%` }} /></View>;
  }
  if (tag === 'hr') return <View style={s.hr} />;
  if (tag === 'form') return <GetForm n={n} />;
  if (tag === 'input' || tag === 'select' || tag === 'textarea') return <Input n={n} />;
  if (/^h[1-6]$/.test(tag)) {
    const lvl = c.includes('d1') || c.includes('d2') ? 1 : c.includes('d3') ? 1 : c.includes('d4') ? 3 : Number(tag[1]);
    // an "i" in a heading stands beside its words (inside them it ran into the last letter)
    const tip = n.kids.find((k): k is Extract<SNode, { t: 'c' }> => k.t === 'c' && k.c === INFO_TIP);
    const said = tip ? n.kids.filter((k) => k !== tip) : n.kids;
    const head = <Text accessibilityRole="header" style={[s.head, textOut(lvl <= 1 ? type.h1 : lvl === 2 ? type.h2 : type.h3, headingInherit(scope.parentText), m?.t), scope.inSpaced ? s.noGap : null, css ? { marginTop: m!.v.marginTop, marginBottom: m!.v.marginBottom } : null, tip ? { flexShrink: 1, marginTop: 0, marginBottom: 0 } : null]}><Nodes nodes={said} inText /></Text>;
    return tip ? <View style={{ marginBottom: scope.inSpaced ? 0 : space.sm, flexShrink: 1 }}><Tip text={str(tip.p.text)} k={str(tip.p.k)} topic={str(tip.p.topic)} label={str(tip.p.label)} testID={str(tip.p.testId)}>{head}</Tip></View> : head;
  }
  if (tag === 'p' || tag === 'figcaption' || tag === 'blockquote' || tag === 'address' || tag === 'pre' || tag === 'caption') {
    const tx: TextStyle = { ...(c.includes('small') ? type.small : type.body), ...(c.includes('muted') ? { color: color.muted } : {}), ...(c.includes('pt-kicker') ? type.eyebrow : {}), ...(c.includes('lead') ? type.lead : {}) };
    // the empty state with the site's ::before mark: a round grey disc with a tick (va.css, admin-ui.css), then the words
    if (c.includes('adm-empty')) return (
      <View style={[s.empty, css, s.emptyRow]}>
        <View style={s.emptyMark} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Svg width={16} height={16} viewBox="0 0 20 20" fill="none" stroke={color.black} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><Path d="M5 10.5l3.2 3.2L15 7" /></Svg>
        </View>
        <Text style={[type.body, { color: color.muted, flexShrink: 1 }, textOut(scope.text)]}><Nodes nodes={n.kids} inText /></Text>
      </View>
    );
    return <View style={[scope.inSpaced ? null : s.p, css ?? fit]}><Nodes nodes={n.kids} text={textOut(tx, scope.text)} /></View>;
  }
  if (tag === 'a') {
    // a link that is itself a grid (a past booking: plate, words, photos) keeps its columns; as a plain block they fell under each other (REQ-1516)
    const grid = m?.h.grid && !c.some((x) => x === 'btn' || x.startsWith('btn--')) ? (m.h.tracks ? <TrackGrid tracks={m.h.tracks} style={css} kids={n.kids} /> : (m.h.cols ?? 1) > 1 ? <Grid cols={m.h.cols!} style={css} kids={n.kids} /> : null) : null;
    return <LinkBlock href={String(n.a?.href ?? '')} kids={n.kids} cls={c} css={grid ? null : css} grid={grid} />;
  }
  const hand = c.includes('muted') ? { color: color.muted } : c.includes('small') ? type.small : undefined;
  const text = hand ? textOut(hand, scope.text) : undefined;
  if (m && !m.h.swipe && !m.h.flex && staysOne(n, scope.chain.slice(0, -1))) return <StateGrid cols={m.h.grid ? m.h.cols ?? 1 : 1} tracks={m.h.grid ? m.h.tracks : undefined} style={css} kids={n.kids} />;
  if (m && m.h.swipe) return <SwipeRow each={m.h.swipe} style={css} kids={n.kids} />;
  if (m && m.h.grid && m.h.tracks) return <TrackGrid tracks={m.h.tracks} style={css} kids={n.kids} />;
  if (m && m.h.grid && (m.h.cols ?? 1) > 1) return <Grid cols={m.h.cols!} style={css} kids={n.kids} />;
  // the dark hero panels' red corner glow, which the site draws with ::before (admin-ui.css .adm-today)
  // drawn only where the app's own skin asks for it (app-skin.ts GLOW, RED_PANEL): the site's CSS gradients are not drawn
  const glow = m?.h.gradient === GLOW ? 'corner' : m?.h.gradient === RED_PANEL ? 'red' : null;
  return <View style={[css ?? [boxStyle(c), scope.inSpaced ? s.noGap : null, ...fit], glow && { overflow: 'hidden' }]}>{glow ? <Glow id={`glow-${c[0] ?? 'panel'}`} tone={glow} /> : null}<Nodes nodes={n.kids} text={text} /></View>;
}

/** The site's progress ring (components/portal-ui Ring): its bar length lives in CSS custom properties the app does not
 *  read, so it is drawn here from the ring's own label ("Rental days this month: 4 of 100"), the words in its middle. */
function Ring({ n }: { n: Extract<SNode, { t: 'el' }> }) {
  const dark = useOnDark();
  const svg = n.kids.find((k): k is Extract<SNode, { t: 'el' }> => k.t === 'el' && k.tag === 'svg');
  const label = n.kids.filter((k) => k !== svg);
  const hit = /([\d.]+)\s*(?:of|\/)\s*([\d.]+)/.exec(String(n.a?.['aria-label'] ?? ''));
  const share = hit && Number(hit[2]) > 0 ? Math.min(1, Number(hit[1]) / Number(hit[2])) : 0;
  const size = Math.min(Number(svg?.a?.width) || 112, 112), wide = 10, r = (size - wide) / 2, around = 2 * Math.PI * r;
  return (
    <View accessibilityRole="image" accessibilityLabel={String(n.a?.['aria-label'] ?? '')} style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={dark ? 'rgba(255,255,255,0.18)' : color.line} strokeWidth={wide} fill="none" />
        {share > 0 ? <Circle cx={size / 2} cy={size / 2} r={r} stroke={dark === 'red' ? color.white : color.red} strokeWidth={wide} fill="none" strokeLinecap="round"
          strokeDasharray={`${around * share} ${around}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} /> : null}
      </Svg>
      <RingWords nodes={label} />
    </View>
  );
}

/** The ring's words: the number, and under it the small words ("0" over "of 100 days", which ran together on one line). */
function RingWords({ nodes }: { nodes: SNode[] }) {
  const small: SNode[] = [];
  const main = (ns: SNode[]): SNode[] => ns.flatMap((k): SNode[] => {
    if (k.t === 'el' && k.tag === 'small') { small.push(k); return []; }
    return k.t === 'el' ? [{ ...k, kids: main(k.kids) }] : [k];
  });
  const top = main(nodes);
  return <View style={{ alignItems: 'center', maxWidth: '76%' }}><Nodes nodes={top} />{small.length ? <Nodes nodes={small} /> : null}</View>;
}

/** An inline SVG icon of the site, drawn with react-native-svg at the size its CSS or attributes give; currentColor is the text colour in force. */
const SVG_PARTS: Record<string, unknown> = { text: SvgText, tspan: TSpan, path: Path, circle: Circle, rect: Rect, line: Line, polyline: Polyline, polygon: Polygon, g: G, ellipse: Ellipse };
/** The least a chart with words in it is shrunk: under this it scrolls sideways (its labels were 4 pt high on a phone). */
const CHART_MIN = 0.72;
function Icon({ n }: { n: Extract<SNode, { t: 'el' }> }) {
  const scope = useScope();
  const m = matchCss('svg', classes(n), scope.chain);
  const [room, setRoom] = useState(0);
  if (m.hide || n.a?.['aria-hidden'] === 'false') return null;
  const ink = (typeof m.t.color === 'string' ? m.t.color : typeof scope.text.color === 'string' ? scope.text.color : color.ink) as string;
  const a = n.a ?? {};
  const box = typeof a.viewBox === 'string' ? a.viewBox.trim().split(/[\s,]+/).map(Number) : null;
  const vbW = box?.[2] || 0, vbH = box?.[3] || 0;
  // a drawing as wide as its place (a chart), not an icon of a set size
  const wide = vbW > 0 && (typeof m.v.width === 'string' || a.width === '100%' || (m.v.width === undefined && a.width === undefined && vbW > 64));
  const w = typeof m.v.width === 'number' ? m.v.width : Number(a.width) || 20;
  const h = typeof m.v.height === 'number' ? m.v.height : Number(a.height) || w;
  if (wide && !n.kids.some(draws)) return null; // a chart of no points left an empty box
  const words = wide && hasWords(n);
  const drawnW = wide ? (words ? Math.max(room, vbW * CHART_MIN) : room) : w;
  const scale = wide && drawnW ? drawnW / vbW : 1;
  const chain = [...scope.chain, { tag: 'svg', cls: classes(n) }];
  const paint = (x: unknown) => (x === 'currentColor' ? ink : typeof x === 'string' ? x : undefined);
  const draw = (k: SNode, i: number, inWords = false): ReactNode => {
    if (k.t === 'text') return inWords ? k.v : null;
    if (k.t !== 'el') return null;
    const P = SVG_PARTS[k.tag] as ((p: Record<string, unknown>) => ReactNode) | undefined;
    if (!P) return null;
    const { className: _c, ...rest } = (k.a ?? {}) as Record<string, unknown>;
    const props: Record<string, unknown> = { ...rest, key: i };
    if ('fill' in rest) props.fill = paint(rest.fill); if ('stroke' in rest) props.stroke = paint(rest.stroke);
    // the site colours a chart's lines and bars by class (css-native.mjs $fill, $stroke)
    const c = matchCss(k.tag, classes(k), chain);
    if (c.h.fill) props.fill = paint(c.h.fill); if (c.h.stroke) props.stroke = paint(c.h.stroke);
    if (c.h.strokeWidth) props.strokeWidth = c.h.strokeWidth / (wide ? scale : 1);
    if (c.h.dash && /[\s,]/.test(c.h.dash)) props.strokeDasharray = c.h.dash;
    if (typeof c.v.opacity === 'number') props.opacity = c.v.opacity;
    const txt = k.tag === 'text' || k.tag === 'tspan';
    if (txt) { delete props.width; delete props.height; if (typeof c.t.fontSize === 'number') props.fontSize = c.t.fontSize; if (k.tag === 'text') { props.fontFamily = font.text; if (!props.fill) props.fill = ink === color.ink ? color.muted : ink; } }
    return <P {...props}>{k.kids.map((x, j) => draw(x, j, txt))}</P>;
  };
  if (wide) {
    const tall = typeof m.v.height === 'number' ? m.v.height : (drawnW * vbH) / vbW;
    const art = drawnW ? <Svg width={drawnW} height={tall} viewBox={a.viewBox as string} preserveAspectRatio={a.preserveAspectRatio === 'none' || typeof m.v.height === 'number' ? 'none' : undefined}>{n.kids.map((k, i) => draw(k, i))}</Svg> : null;
    return (
      <View style={{ width: '100%', maxWidth: m.v.maxWidth, minWidth: 0, flexShrink: 1, minHeight: tall || 40 }} onLayout={(e) => setRoom(e.nativeEvent.layout.width)} accessible={!!a['aria-label']} accessibilityRole={a['aria-label'] ? 'image' : undefined} accessibilityLabel={typeof a['aria-label'] === 'string' ? a['aria-label'] : undefined}>
        {drawnW > room + 1 ? <ScrollView horizontal>{art}</ScrollView> : art}
      </View>
    );
  }
  return (
    <Svg width={w} height={h} viewBox={typeof a.viewBox === 'string' ? a.viewBox : `0 0 ${w} ${h}`} fill={paint(a.fill ?? 'none')} stroke={paint(a.stroke)} strokeWidth={a.strokeWidth as number | undefined}
      strokeLinecap={a.strokeLinecap as 'round' | undefined} strokeLinejoin={a.strokeLinejoin as 'round' | undefined} style={[m.v as ViewStyle, { width: w, height: h }]}>
      {n.kids.map((k, i) => draw(k, i))}
    </Svg>
  );
}

const draws = (k: SNode): boolean => k.t === 'el' && (k.tag === 'g' ? k.kids.some(draws) : k.tag === 'path' ? String(k.a?.d ?? '').length > 8 : /^poly/.test(k.tag) ? String(k.a?.points ?? '').trim().split(/\s+/).length > 1 : true);
const hasWords = (n: SNode): boolean => n.t === 'el' && (n.tag === 'text' || n.kids.some(hasWords));

/** A CSS grid of N columns: each child gets an equal share of the row, less the gaps (measured, as percentages and gaps do not add up in React Native). */
function Grid({ cols: set, style, kids }: { cols: number; style: unknown; kids: SNode[] }) {
  const [w, setW] = useState(0);
  // with larger text three or four figures a row broke inside their words on a phone ("Overdu" and "e"): two a row
  const { fontScale, width } = useWindow();
  const cols = fontScale > 1.2 && width < 600 && (set === 3 || set === 4) ? 2 : set;
  const flat = StyleSheet.flatten(style as ViewStyle) ?? {};
  const lay = useLayout();
  // the CSS gap counts too when only `gap` is set (the To do board's 1px hairlines wrapped three tiles a row to two)
  const cssGap = typeof flat.columnGap === 'number' ? flat.columnGap : typeof flat.gap === 'number' ? flat.gap : 0;
  // REQ-853: two columns across a spanned dual screen take the hinge as their gap, so no cell sits under it
  const gap = lay.split && cols === 2 && w > lay.width * 0.8 ? Math.max(cssGap, lay.split.gap) : cssGap;
  const num = (x: unknown) => (typeof x === 'number' ? x : 0);
  // the cells share the width inside the padding and the border (a bordered grid of two wrapped to one a row)
  const pad = num(flat.paddingLeft) + num(flat.paddingRight) + num(flat.borderLeftWidth ?? flat.borderWidth) + num(flat.borderRightWidth ?? flat.borderWidth);
  // a hair under the share: a phone lays views out on its pixel grid (3 px a point), and cells summing to the exact
  // width can come out a pixel wider and wrap a row of three to two (the To do board on an iPhone, Dec 12); the cells of
  // a full row then grow to close that hair, so the board still fills the width
  const cell = w ? Math.floor((w - pad - gap * (cols - 1)) / cols) - 1 : undefined;
  // the gap between cells is placed by this grid: RN's own gap on the row would add it a second time
  const own = { columnGap: gap, gap: undefined } as ViewStyle;
  const items = kids.filter((k) => k.t !== 'text' || k.v.trim());
  const scope = useScope();
  const inCell = useMemo(() => ({ ...scope, cell: true }), [scope]);
  const spans = items.map((k) => (k.t === 'el' ? Math.min(cols, matchCss(k.tag, classes(k)).h.span ?? 1) : 1));
  // which cells sit in a full row (a short last row keeps its cells' width, as CSS grid does)
  const full: boolean[] = [];
  for (let i = 0, used = 0, row: number[] = []; i <= spans.length; i++) {
    const sp = spans[i];
    // a lone last cell of a two-column grid takes the row (the To do board's seventh tile stood alone at half width)
    if (sp === undefined || used + sp > cols) { row.forEach((j) => { full[j] = used === cols || (sp === undefined && cols === 2 && row.length === 1); }); row = []; used = 0; if (sp === undefined) break; }
    row.push(i); used += sp;
  }
  return (
    <View style={[style as ViewStyle, own, { flexDirection: 'row', flexWrap: 'wrap', rowGap: typeof flat.rowGap === 'number' ? flat.rowGap : typeof flat.gap === 'number' ? flat.gap : 0 }]} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {items.map((k, i) => {
        const span = spans[i]!;
        return <View key={i} style={{ width: cell ? cell * span + gap * (span - 1) : `${(100 / cols) * span - 2}%`, flexGrow: cell && full[i] ? 1 : 0 }}><ScopeCtx.Provider value={inCell}><Nodes nodes={[k]} /></ScopeCtx.Provider></View>;
      })}
    </View>
  );
}

/** A part that keeps something of its own (typed words, an open conversation), not only a link. */
const keeps = (n: SNode): boolean => (n.t === 'c' ? n.c !== 'components/Link.tsx#default' || !!n.kids?.some(keeps) : n.t === 'el' && (n.tag === 'input' || n.tag === 'textarea' || n.tag === 'select' || n.kids.some(keeps)));
/** A box that is laid out in other boxes at another width of the window and holds such parts. */
const staysOne = (n: Extract<SNode, { t: 'el' }>, chain: Comp[]): boolean => {
  const items = n.kids.filter((k) => k.t !== 'text' || k.v.trim());
  return items.length > 1 && !items.some(isInline) && gridChanges(n.tag, classes(n), chain) && items.some(keeps);
};
/** Such a box has the same boxes inside it at every width, only laid out again: one column on a folded phone and two on
 *  an open one were two different trees, and React began every part inside them anew (REQ-1323). */
function StateGrid({ cols, tracks, style, kids }: { cols: number; tracks?: Array<number | 'fr' | 'auto'>; style: unknown; kids: SNode[] }) {
  const [w, setW] = useState(0);
  const flat = StyleSheet.flatten(style as ViewStyle) ?? {};
  const scope = useScope();
  const num = (x: unknown) => (typeof x === 'number' ? x : 0);
  const gap = num(flat.columnGap ?? flat.gap), rowGap = num(flat.rowGap ?? flat.gap);
  const items = kids.filter((k) => k.t !== 'text' || k.v.trim());
  const many = Math.max(tracks?.length ?? cols, 1);
  const room = w - num(flat.paddingLeft) - num(flat.paddingRight) - num(flat.borderLeftWidth ?? flat.borderWidth) - num(flat.borderRightWidth ?? flat.borderWidth) - gap * (many - 1) - many;
  const inCell = useMemo(() => (many > 1 && !tracks ? { ...scope, cell: true } : scope), [scope, many, tracks]);
  const set = tracks?.reduce<number>((a, t) => a + num(t), 0) ?? 0;
  const shares = tracks ? tracks.filter((t) => typeof t !== 'number').length : many;
  const share = Math.max(0, (room - set) / Math.max(1, shares));
  let at = 0;
  return (
    <View style={[style as ViewStyle, many > 1 ? { flexDirection: 'row', flexWrap: 'wrap', gap: undefined, columnGap: gap, rowGap } : null]} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {items.map((k, i) => {
        const span = k.t === 'el' ? Math.min(many, matchCss(k.tag, classes(k), scope.chain).h.span ?? 1) : 1;
        if (at % many + span > many) at = 0;
        const from = at % many; at += span;
        let width = gap * (span - 1);
        for (let j = from; j < from + span; j++) width += typeof tracks?.[j] === 'number' ? (tracks[j] as number) : share;
        return <View key={i} style={many > 1 ? { width: w ? width : `${(100 / many) * span - 2}%`, minWidth: 0 } : null}><ScopeCtx.Provider value={inCell}><Nodes nodes={[k]} /></ScopeCtx.Provider></View>;
      })}
    </View>
  );
}

/** A strip of wide cards swiped sideways, one at a time (the site's scroll-snap grids: the week of shifts, promotions).
 *  Each cell is a row, so a card that fills its place fills the width (as a column it cut the card's height). */
function SwipeRow({ each, style, kids }: { each: number | `${number}%`; style: unknown; kids: SNode[] }) {
  const [w, setW] = useState(0);
  const flat = StyleSheet.flatten(style as ViewStyle) ?? {};
  const gap = typeof flat.columnGap === 'number' ? flat.columnGap : space.md;
  const cell = typeof each === 'number' ? each : Math.round((w * parseFloat(each)) / 100);
  const still = useReducedMotion();
  const page = useContext(AnchorCtx);
  const strip = useRef<ComponentRef<typeof ScrollView>>(null);
  // a link to a card of the strip (the days above the week of shifts) slides the strip to it, as the site does
  const mark = (k: SNode, i: number) => (v: ComponentRef<typeof View> | null) => {
    if (k.t === 'el' && typeof k.a?.id === 'string') page?.set(k.a.id, v, () => strip.current?.scrollTo({ x: i * (cell + gap), animated: !still }));
  };
  return (
    <ScrollView ref={strip} horizontal showsHorizontalScrollIndicator={false} decelerationRate="fast" snapToInterval={cell ? cell + gap : undefined} style={{ alignSelf: 'stretch', flexGrow: 0, marginBottom: space.md }}
      contentContainerStyle={{ columnGap: gap, alignItems: 'flex-start' }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {kids.filter((k) => k.t !== 'text' || k.v.trim()).map((k, i) => <View key={i} ref={mark(k, i)} collapsable={false} style={{ width: cell || 280, flexDirection: 'row' }}><Nodes nodes={[k]} /></View>)}
    </ScrollView>
  );
}

/** A grid with sized columns ("2.6rem 1fr", "auto 1fr"): rows of cells, a length is that wide, auto is its content's
 *  width, fr shares what is left. */
function TrackGrid({ tracks, style, kids }: { tracks: Array<number | 'fr' | 'auto'>; style: unknown; kids: SNode[] }) {
  const flat = StyleSheet.flatten(style as ViewStyle) ?? {};
  const { chain } = useScope();
  const gap = typeof flat.columnGap === 'number' ? flat.columnGap : 0;
  const rowGap = typeof flat.rowGap === 'number' ? flat.rowGap : 0;
  const items = kids.filter((k) => k.t !== 'text' || k.v.trim());
  const { fontScale } = useWindow();
  // REQ-1322: larger text: words beside words no longer fit, so each part takes the row (an icon stays beside its words)
  const one = fontScale > 1.2 && items.some((k, i) => tracks[i % tracks.length] === 'auto' && textOf([k]).length > 6);
  // a part that spans every column takes a row of its own (a list row's second line)
  const wide = (k: SNode) => one || (k.t === 'el' && (matchCss(k.tag, classes(k), chain).h.span ?? 1) >= tracks.length);
  const rows: Array<Array<SNode | null>> = []; const whole = new Set<Array<SNode | null>>();
  let open: Array<SNode | null> | null = null;
  for (const k of items) {
    if (wide(k)) { const r = [k]; whole.add(r); rows.push(r); open = null; continue; }
    // "grid-column: 2" starts in that column, the ones before it left empty
    const start = !one && k.t === 'el' ? Math.min(matchCss(k.tag, classes(k), chain).h.start ?? 0, tracks.length) : 0;
    if (!open || open.length === tracks.length || (start > 0 && open.length >= start)) { open = []; rows.push(open); }
    while (open.length < start - 1) open.push(null);
    open.push(k);
  }
  return (
    <View style={[style as ViewStyle, { flexDirection: 'column', flexWrap: 'nowrap', alignItems: 'stretch', rowGap }]}>
      {rows.map((r, i) => (
        <View key={i} style={{ flexDirection: 'row', alignSelf: 'stretch', columnGap: gap, alignItems: (flat.alignItems as ViewStyle['alignItems']) ?? 'stretch' }}>
          {r.map((k, j) => { const t = whole.has(r) ? 'fr' : tracks[j]; return <View key={j} style={typeof t === 'number' ? { width: textOf(k ? [k] : []).trim() ? Math.round(t * Math.max(1, fontScale)) : t /* a column of words widens with them */, flexShrink: 0 } : t === 'auto' ? { flexShrink: 0, maxWidth: '60%' } : { flex: 1, minWidth: 0 }}>{k ? <Nodes nodes={[k]} /> : null}</View>; })}
        </View>
      ))}
    </View>
  );
}

/** The kit's boxes by class (web/src/styles: admin.css, portal.css). */
function boxStyle(c: string[]): ViewStyle[] {
  const st: ViewStyle[] = [];
  if (c.includes('adm-head')) st.push(s.headBox);
  if (c.includes('adm-head__actions') || c.includes('adm-actions') || c.includes('pt-actions') || c.includes('row') || c.includes('btn-row')) st.push(s.actions);
  if (c.includes('pt-card') || c.includes('adm-card') || c.includes('card')) st.push(s.card);
  if (c.includes('adm-card--warn')) st.push({ borderColor: color.warnLine, backgroundColor: color.warnSoft });
  if (c.includes('pt-card--next')) st.push({ borderColor: color.ink, borderWidth: 1.5 });
  if (c.includes('pt-card__head')) st.push(s.cardHead);
  if (c.includes('adm-tiles')) st.push(s.tiles);
  if (c.includes('adm-tile')) st.push(s.tile);
  if (c.includes('is-warn')) st.push({ borderColor: color.red });
  if (c.includes('notice') || c.includes('pt-note') || c.includes('adm-note') || c.includes('callout')) st.push(s.note);
  return st;
}

/** The space under a part: none where the page or a .stack keeps the space itself. */
const useTail = () => (useScope().inSpaced ? 0 : space.md);
const isSearch = (k: SNode) => k.t === 'el' && k.tag === 'form' && !k.a?.['data-action'] && String(k.a?.method ?? 'get').toLowerCase() === 'get';

/** The site's tab rows (ui-kit.css: the segmented control): a grey track, the open tab black with a red line, its count in a red pill.
 *  Filters stay chips. */
const TABS = ['ui-tabs', 'adm-tabs', 'bk-tabs', 'ph-tabs', 'vs-tabs--top'];
const COUNTS = ['pt__count', 'bk-tabs__n', 'ui-count'];
function Chips({ n }: { n: SNode }) {
  const ctx = useScreen();
  const tail = useTail();
  const items: Array<{ label: string; href: string; on: boolean; count: string }> = [];
  const tabs = TABS.some((t) => classes(n).includes(t));
  // a tab's count is its own pill, not a part of its name
  const counted = (kids: SNode[]) => kids.filter((k) => classes(k).some((c) => COUNTS.includes(c)));
  const words = (kids: SNode[]) => textOf(tabs ? kids.filter((k) => !classes(k).some((c) => COUNTS.includes(c))) : kids);
  const countOf = (kids: SNode[]) => (tabs ? textOf(counted(kids)) : '');
  const visit = (k: SNode) => {
    if (k.t === 'c' && typeof k.p.href === 'string') items.push({ label: words(k.kids ?? []), count: countOf(k.kids ?? []), href: k.p.href, on: k.p['aria-current'] === 'page' || k.p['aria-current'] === true });
    else if (k.t === 'el' && k.tag === 'a' && typeof k.a?.href === 'string') items.push({ label: words(k.kids), count: countOf(k.kids), href: k.a.href, on: k.a['aria-current'] === 'page' });
    else if (k.t !== 'text') k.kids?.forEach(visit);
  };
  n.t === 'el' && n.kids.forEach(visit);
  if (!items.length) return null;
  if (tabs) return <SegTabs style={{ marginBottom: tail }} current={items.find((i) => i.on)?.href ?? null} onPick={(href) => ctx.open(href)} items={items.map((i) => ({ key: i.href, label: i.label, count: i.count }))} />;
  return (
    <FadeRow contentContainerStyle={{ gap: space.sm, paddingVertical: space.xs }} style={{ marginBottom: tail, flexGrow: 0 }}
      accessibilityLabel={typeof n.t === 'string' && n.t === 'el' ? String(n.a?.['aria-label'] ?? '') : undefined}>
      {items.map((i) => <FocusItem key={i.href + i.label} on={i.on}><Chip label={i.label} on={i.on} onPress={() => ctx.open(i.href)} /></FocusItem>)}
    </FadeRow>
  );
}

const ACTION_ROWS = ['adm-head__actions', 'bk-head__acts', 'adm-today__actions', 'pu-hero__actions'];
const SORTED_BODY = 'features/admin/SortTable.tsx#SortedBody';
const CAR_ROWS = 'features/admin/SortTable.tsx#CarRows';
/** How many rows a long table shows before Show all (the body's limit, or the fold of its car rows). */
const foldOf = (n: SNode): number | undefined => {
  if (n.t === 'text') return undefined;
  if (n.t === 'c' && (n.c === SORTED_BODY || n.c === CAR_ROWS)) { const v = n.p.limit ?? n.p.fold; return typeof v === 'number' ? v : undefined; }
  for (const k of n.kids ?? []) { const v = foldOf(k); if (v !== undefined) return v; }
  return undefined;
};
/** The car of each row of a table (REQ-1356), from the body the site drew. */
const carsOf = (n: SNode): Array<string | null> | null => {
  if (n.t === 'text') return null;
  if (n.t === 'c' && (n.c === SORTED_BODY || n.c === CAR_ROWS)) return Array.isArray(n.p.cars) ? (n.p.cars as Array<string | null>) : null;
  for (const k of n.kids ?? []) { const c = carsOf(k); if (c) return c; }
  return null;
};
/** Rows of a table as cards: the first cell is the card's title, every other cell is its column's label and value. */
function TableCards({ n }: { n: SNode }) {
  const ctx = useScreen();
  const tail = useTail();
  const { width } = useWindow();
  const sortOf = useSortOf(ctx.path);
  const keeps = useCarKeeps(ctx.path, useMemo(() => carsOf(n), [n]));
  const [all, setAll] = useState(false);
  const fold = useMemo(() => foldOf(n), [n]);
  const rows: SNode[][] = []; let head: string[] = [];
  const cells = (tr: SNode) => (tr.t === 'el' ? tr.kids.filter((k) => k.t === 'el' && (k.tag === 'td' || k.tag === 'th')) : []);
  const walkRows = (k: SNode, inHead: boolean) => {
    // the site's sortable body (features/admin/SortTable.tsx): its rows in the order the address or the person's saved choice asks for
    if (k.t === 'c' && k.c === SORTED_BODY) {
      const items = (Array.isArray(k.p.items) ? k.p.items : []) as Array<{ k: string; v: SortValues; node?: { $nodes?: SNode[] } }>;
      sortItems(items.filter((_, i) => keeps(i)), sortOf(k.p as unknown as SortOf), (i) => i.v).forEach((i) => i.node?.$nodes?.forEach((x) => walkRows(x, inHead)));
      return;
    }
    if (k.t === 'c' && k.c === CAR_ROWS) { k.kids?.filter((_, i) => keeps(i)).forEach((x) => walkRows(x, inHead)); return; }
    if (k.t === 'c') { k.kids?.forEach((x) => walkRows(x, inHead)); return; }
    if (k.t !== 'el') return;
    if (k.tag === 'tr') { const cs = cells(k); if (inHead || cs.every((x) => x.t === 'el' && x.tag === 'th')) { if (!head.length) head = cs.map((x) => textOf(x.t === 'el' ? x.kids : [])); } else rows.push(cs); return; }
    if (k.tag === 'caption') return;
    k.kids.forEach((x) => walkRows(x, inHead || k.tag === 'thead'));
  };
  if (n.t === 'el') n.kids.forEach((k) => walkRows(k, false));
  if (!rows.length) return null;
  const cut = fold !== undefined && !all && rows.length > fold;
  // only the site's card tables (.adm-table--cards) become cards on a phone; any other table keeps its columns and scrolls
  // (core.css: a table of three or more columns whose cells carry data-label stacks too)
  const labelled = rows.some((cs) => cs.some((c) => c.t === 'el' && c.a?.['data-label'] !== undefined)) && Math.max(head.length, ...rows.map((r) => r.length)) >= 3;
  // a column headed by a letter or two (A, B, #) holds a mark, not words
  const narrow = (j: number) => (/^\S{1,2}$/.test(head[j] ?? '') && rows.every((r) => textOf(r[j]?.t === 'el' ? r[j].kids : []).length <= 3) ? { width: 48 } : null);
  // a plain table wider than the screen is cards too: read sideways, a value loses its row (a table of marks, A and B, or of months keeps its columns)
  const cols = Math.max(head.length, ...rows.map((r) => r.length));
  const series = head.slice(1).filter((h) => /\b(19|20)\d\d\b|^\d|^(year|month|week) /i.test(h)).length > 1;
  const tooWide = cols >= 3 && cols <= 10 && !series && head.length > 0 && cols * 150 > width && !rows.some((r) => r.some((_, j) => j > 0 && narrow(j)));
  if (!classes(n).includes('adm-table--cards') && !labelled && !tooWide) return (
    <ColumnTable head={head} rows={rows} narrow={narrow} fixed={cols * 150 > width} style={{ marginBottom: tail }} />
  );
  return (
    <View style={{ marginBottom: tail - space.sm }}>
      {(cut ? rows.slice(0, fold) : rows).map((cs, i) => <RowCard key={i} cs={cs} head={head} />)}
      {cut ? <Button label={`Show all ${rows.length}`} variant="ghost" size="sm" onPress={() => setAll(true)} testID="table-show-all" /> : null}
    </View>
  );
}
/** Words that keep their width beside other parts of a row: one short word, a status ("To do"), a count ("9 of 11"). */
const stays = (t: string, box = false) => (t.length <= 12 && !/\s/.test(t) && (!box || t.length > 0)) || /^(\S+ \S+)$/.test(t) && t.length <= 7 || /^\d+ of \d+$/.test(t);
/** A table that keeps its columns: wider than the screen, its first column stays in place while the others scroll. */
function ColumnTable({ head, rows, narrow, fixed, style }: { head: string[]; rows: SNode[][]; narrow: (j: number) => { width: number } | null; fixed: boolean; style: ViewStyle }) {
  // a line is as tall as its taller half
  const [tall, setTall] = useState<Record<number, number>>({});
  const fit = (i: number) => (e: LayoutChangeEvent) => { const h = Math.ceil(e.nativeEvent.layout.height); setTall((t) => (h > (t[i] ?? 0) ? { ...t, [i]: h } : t)); };
  const cut = fixed && rows.every((r) => r.length > 1) ? 1 : 0;
  const part = (from: number, to: number) => (<>
    {head.length ? <View onLayout={cut ? fit(-1) : undefined} style={[s.tRow, { borderBottomWidth: 1.5, borderBottomColor: color.ink, minHeight: tall[-1] }]}>{head.slice(from, to).map((h, j) => <View key={j} style={[s.tCell, narrow(from + j)]}><Text style={[type.small, { fontFamily: font.semi, color: color.ink }]}>{h}</Text></View>)}</View> : null}
    {rows.map((cs, i) => (
      <View key={i} onLayout={cut ? fit(i) : undefined} style={[s.tRow, { minHeight: tall[i] }]}>
        {cs.slice(from, to).map((cell, j) => <View key={j} style={[s.tCell, narrow(from + j)]}><Nodes nodes={cell.t === 'el' ? cell.kids : []} /></View>)}
      </View>
    ))}
  </>);
  return (
    <View style={[s.sheet, { flexDirection: 'row' }, style]}>
      {cut ? <View style={{ borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: color.line }}>{part(0, 1)}</View> : null}
      <ScrollView horizontal style={{ flex: 1 }} contentContainerStyle={{ flexDirection: 'column' }}>{part(cut, Infinity)}</ScrollView>
    </View>
  );
}
/** One row of a card table: its title and first details, the rest behind "All details" (REQ-998 design pass: a car was a
 *  ten-line table on the phone). */
const ROW_SHOWN = 4;
/** Something is drawn: a span counts for what is in it (the two buttons of a cell stand in one). */
const drawn = (k: SNode): boolean => k.t === 'c' || (k.t === 'el' && (k.tag !== 'span' || k.kids.some(drawn)));
const clients = (k: SNode): boolean => k.t === 'c' || (k.t === 'el' && k.kids.some(clients));
const firstHref = (nodes: SNode[]): string | null => {
  for (const k of nodes) {
    const x = asHost(k);
    if (x.t === 'el') { if (x.tag === 'a' && typeof x.a?.href === 'string') return x.a.href; const h = firstHref(x.kids); if (h) return h; }
    else if (k.t === 'c' && k.kids) { const h = firstHref(k.kids); if (h) return h; }
  }
  return null;
};
/** Words of a link: its parts apart (a car's name and its plate stood as one word). */
const partsOf = (ns: SNode[]): string => {
  let said = '', last: SNode[] | null = null;
  const walk = (list: SNode[]) => list.forEach((k) => {
    if (k.t !== 'text') { walk(k.kids ?? []); return; }
    if (last && last !== list && said.trim() && !/\s$/.test(said) && /^[^\s,.:;·)]/.test(k.v)) said += ' · ';
    said += k.v; if (k.v) last = list;
  });
  walk(ns);
  return said.replace(/\s+/g, ' ').trim();
};
const linkWords = (ns: SNode[]): string => { for (const k of ns) { const h = asHost(k); if (h.t === 'el' && h.tag === 'a') return partsOf(h.kids); if (h.t !== 'text') { const t = linkWords(h.kids ?? []); if (t) return t; } } return ''; };
/** The nodes with the first link's words left out, a space between the parts. */
const noLink = (n: SNode): SNode => { const h = asHost(n); return h.t === 'text' ? h : h.t === 'el' && h.tag === 'a' ? { t: 'text', v: ' ' } : h.t === 'el' ? { ...h, kids: [...h.kids.map(noLink), { t: 'text', v: ' ' }] } : h; };
/** REQ-1253 (the owner, Dec 16: "the admin car tab and bookings tab look like shit"): a row of a table is an iOS list card: its
 *  title in 17 pt semibold with a chevron when it opens something (the whole card opens it), then its details as quiet
 *  label and value lines under hairlines, the rest behind "All details". */
function RowCard({ cs, head }: { cs: SNode[]; head: string[] }) {
  const ctx = useScreen();
  const [all, setAll] = useState(false);
  const filled = cs.map((cell, j) => ({ cell, j })).filter(({ cell }) => { const kids = cell.t === 'el' ? cell.kids : []; return kids.length && (textOf(kids) || kids.some(drawn)); });
  const { fontScale } = useWindow();
  const scope = useScope();
  const inCard = useMemo(() => ({ ...scope, tight: true }), [scope]);
  // a value at the right of its line (app-skin: a pill there stands right too)
  // (the small line under the name reads as a line of text, not as part of the bold name)
  const inTitle = useMemo(() => ({ ...inCard, chain: [...scope.chain, { tag: 'td', cls: ['app-title'] }] }), [inCard, scope]);
  const inValue = useMemo(() => ({ ...inCard, chain: [...scope.chain, { tag: 'td', cls: ['app-value'] }] }), [inCard, scope]);
  // what is drawn of a cell: not the parts the app leaves out
  const seen = (ns: SNode[]): SNode[] => ns.filter((k) => k.t === 'text' || !(hidden(k) || (k.t === 'el' && look(k, scope.chain).hide))).map((k) => (k.t === 'el' ? { ...k, kids: seen(k.kids) } : k));
  const kidsOf = (cell: SNode | undefined) => (cell?.t === 'el' ? cell.kids : []);
  // the card's title: the first cell with words (a table can open with an empty cell or a picture), before the rest
  // (a cell that is only a badge, "Normal", or a rank, "1", names nothing)
  const at = filled.find(({ cell }) => /[^\s\d.#]/.test(textOf(kidsOf(cell))) && !onlyBadge(kidsOf(cell))) ?? filled.find(({ cell }) => textOf(kidsOf(cell)));
  if (at && at !== filled[0]) { filled.splice(filled.indexOf(at), 1); filled.unshift(at); }
  // a cell of buttons only is never folded away
  const shown = all ? filled : filled.filter(({ cell }, i) => i < ROW_SHOWN || (!textOf(kidsOf(cell)) && kidsOf(cell).some(clients)));
  const more = filled.length - shown.length;
  const first = kidsOf(at?.cell ?? cs[0]);
  const href = firstHref(first);
  // a link names the row; the words around it ("sample photos", a plate) are a quiet line under it
  const title = href ? linkWords(first) || textOf(first) : textOf(first);
  const under = href && title !== textOf(first) ? textOf(first.map(noLink)) : '';
  // a value of many words or one very long word reads from the left under its label
  const long = (t: string) => t.length > 40 || t.split(/\s+/).some((x) => x.length * Math.max(1, fontScale) > 28);
  const wordy = (ns: SNode[]): boolean => ns.every((k) => k.t === 'text' || (k.t === 'el' && !isButton(k) && k.tag !== 'a' && k.tag !== 'img' && k.tag !== 'details' && wordy(k.kids)));
  const clamps = shown.some(({ cell }) => cell !== at?.cell && textOf(kidsOf(cell)).length > 200 && wordy(kidsOf(cell)));
  const blocks = (ns: SNode[]) => ns.some((k) => k.t === 'el' && (!INLINE.has(k.tag) || !!look(k, scope.chain).h.block));
  const body = (
    <ScopeCtx.Provider value={inCard}>
      {shown.map(({ cell, j }, i) => {
        const kids = cell.t === 'el' ? cell.kids : [];
        if (cell === at?.cell) return (
          <View key={j} style={s.rowHead}>
            <View style={{ flex: 1, minWidth: 0 }}>{href && title ? <><Text style={s.rowTitle}>{keep(title)}</Text>{under ? <Text style={type.small}>{keep(under)}</Text> : null}</> : <ScopeCtx.Provider value={inTitle}><Nodes nodes={kids} text={s.rowTitle} /></ScopeCtx.Provider>}</View>
            {href ? <KitIcon name="next" size={18} tint={color.groupedMark} /> : null}
          </View>);
        const label = head[j] === '#' ? 'Rank' : head[j] ?? '';
        // a long value (a task's whole text) reads from the left under its label, not as a ragged right column
        const said = textOf(seen(kids));
        if (long(said)) return (
          <View key={j} style={[s.rowLine, { rowGap: 4 }]}>
            {label ? <Text style={type.small}>{label}</Text> : null}
            {said.length > 200 && wordy(kids) ? <Text style={[type.body, { color: color.ink }]} numberOfLines={all ? undefined : 4}>{keep(said)}</Text> : <Nodes nodes={kids} />}
          </View>
        );
        return (
          <View key={j} style={[s.cell, s.rowLine]}>
            {label ? <Text style={[type.small, s.cellLabel]}>{label}</Text> : null}
            <View style={blocks(kids) ? { flex: 1, minWidth: 0, alignItems: label ? 'flex-end' : 'flex-start' } : [s.values, { justifyContent: label ? 'flex-end' : 'flex-start' }]}><ScopeCtx.Provider value={label ? inValue : inCard}><Nodes nodes={kids} text={label ? { textAlign: 'right', color: color.ink } : undefined} /></ScopeCtx.Provider></View>
          </View>
        );
      })}
      {more > 0 || all || clamps ? <Pressable accessibilityRole="button" accessibilityState={{ expanded: all }} onPress={() => setAll(!all)} hitSlop={6} style={s.rowMore}>
        <Text style={[type.small, { color: color.ink, fontFamily: font.semi, textDecorationLine: 'underline', textDecorationColor: color.red }]}>{all ? 'Fewer details' : more > 0 ? `All details (${more} more)` : 'All details'}</Text>
      </Pressable> : null}
    </ScopeCtx.Provider>
  );
  if (!href) return <View style={s.rowCard}>{body}</View>;
  // the card opens its page; the "All details" and links inside keep their own taps
  return <Pressable accessibilityRole="link" accessibilityLabel={title || undefined} onPress={() => ctx.open(href)} style={({ pressed }) => [s.rowCard, pressed && { backgroundColor: color.field }]}>{body}</Pressable>;
}

/** Nothing but terms and their values, so no button beside a value is lost. */
const pairsOnly = (n: SNode): boolean => n.t === 'el' && n.kids.every((k) => (k.t === 'text' ? !k.v.trim() : k.t === 'el' && (k.tag === 'dt' || k.tag === 'dd' || (k.tag === 'div' && pairsOnly(k)))));
/** One badge and nothing else: it stands at the right of its line, as the words of the lines around it do. */
const onlyBadge = (ns: SNode[]) => { const e = ns.filter((k) => k.t !== 'text' || k.v.trim()); return e.length === 1 && classes(e[0]!).some((x) => x === 'adm-b' || x === 'badge' || x === 'adm-pill'); };
function Kv({ n }: { n: SNode }) {
  const tail = useTail();
  const pairs: Array<[SNode[], SNode[]]> = [];
  let k: SNode[] | null = null;
  const visit = (x: SNode) => {
    if (x.t !== 'el') return;
    if (x.tag === 'dt') k = x.kids;
    else if (x.tag === 'dd') { pairs.push([k ?? [], x.kids]); k = null; }
    else x.kids.forEach(visit);
  };
  if (n.t === 'el') n.kids.forEach(visit);
  // an email or an address does not fit beside its label: it goes under it
  const { fontScale } = useWindow();
  // the words of a value are one line, not the parts of the list's own grid ("Today", "0", "of 320" stood under each other)
  const outer = useScope();
  const scope = useMemo(() => ({ ...outer, container: false, row: false }), [outer]);
  const long = (ns: SNode[]) => { const t = textOf(ns); return t.length > 40 || t.split(/\s+/).some((x) => x.length * Math.max(1, fontScale) > 20); };
  return (
    <ScopeCtx.Provider value={scope}><View style={{ marginBottom: tail }}>
      {pairs.map(([dt, dd], i) => long(dd) ? (
        <View key={i} style={{ paddingVertical: 4 }}>
          <Text style={type.small}><Nodes nodes={dt} inText /></Text>
          <Nodes nodes={dd} text={{ fontFamily: font.medium, color: color.ink }} />
        </View>
      ) : (
        <View key={i} style={[s.cell, textOf(dd).length <= 24 && { alignItems: 'center' }]}>
          {/* a short label keeps its word whole ("Lat" stood over "e") */}
          <Text style={[type.body, { color: color.muted, flexShrink: textOf(dt).length > 14 ? 1 : 0 }]}><Nodes nodes={dt} /></Text>
          <View style={{ ...(onlyBadge(dd) ? { flexDirection: 'row', justifyContent: 'flex-end' } as const : {}), flexGrow: 1, flexShrink: textOf(dd).length > 14 ? 1 : 0, alignItems: 'flex-end' }}><Nodes nodes={dd} text={{ textAlign: 'right', fontFamily: font.medium, color: color.ink }} /></View>
        </View>
      ))}
    </View></ScopeCtx.Provider>
  );
}

function List({ n, ordered }: { n: SNode; ordered: boolean }) {
  const tail = useTail();
  const items = n.t === 'el' ? n.kids.filter((k) => k.t !== 'text') : [];
  // the site's core.css: `ul[class], ol[class] { list-style: none }`, so a list with any class has no markers (REQ-1039:
  // the staff welcome's numbered cards read "1. 1. Welcome"); only the guide article lists (gd-ul, gd-stepblock) keep them
  const cs = classes(n);
  // (and core.css `ol.small`, steps that only set their text size; the rewards' rules)
  const plain = cs.length > 0 && !cs.some((c) => /^gd-/.test(c) || c === 'rw-rules') && !(ordered && cs.includes('small'));
  return (
    <View style={{ marginBottom: tail, gap: space.xs }}>
      {items.map((li, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: space.sm }}>
          {plain ? null : <Text style={type.body}>{ordered ? `${i + 1}.` : '•'}</Text>}
          <View style={{ flex: 1 }}><Nodes nodes={li.t === 'el' ? li.kids : [li]} /></View>
        </View>
      ))}
    </View>
  );
}

function Details({ n }: { n: SNode }) {
  const tail = useTail();
  const [open, setOpen] = useState(n.t === 'el' && !!n.a?.open);
  const kids = n.t === 'el' ? n.kids : [];
  const summary = kids.find((k) => k.t === 'el' && k.tag === 'summary');
  const rest = kids.filter((k) => k !== summary);
  const dark = useOnDark();
  return (
    <View style={[s.details, boxStyle(classes(n)), { marginTop: 0, marginBottom: tail ? space.sm : 0 }]}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={s.summary}>
        <Text style={[type.h3, { flex: 1, minWidth: 0 }, dark ? ON_DARK.text : null]}>{textOf(summary?.t === 'el' ? summary.kids : [])}</Text>
        <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}><KitIcon name="down" size={16} tint={color.onDark} /></View>
      </Pressable>
      {open ? <Nodes nodes={rest} /> : null}
    </View>
  );
}

function Img({ n }: { n: SNode }) {
  const ctx = useScreen();
  // a guide's picture is the box its pins are placed on: no space of its own
  const pinned = !!useScope().chain[useScope().chain.length - 1]?.cls.includes('gd-imgwrap');
  const a = n.t === 'el' ? n.a ?? {} : {};
  const src = typeof a.src === 'string' ? a.src : '';
  if (!src) return null;
  const w = Number(a.width) || 0; const h = Number(a.height) || 0;
  const uri = /^https?:\/\//.test(src) ? src : `${siteOf(ctx)}${src}`;
  // a mark or an icon (the site gives it a small width): its own size, no frame
  if (w && w <= 160) return <Image source={{ uri }} accessibilityLabel={String(a.alt ?? '')} contentFit="contain" style={{ width: w, height: h || w, marginRight: 6 }} />;
  return <Image source={{ uri }} accessibilityLabel={String(a.alt ?? '')} contentFit="cover" style={{ width: '100%', aspectRatio: w && h ? w / h : 16 / 10, borderRadius: pinned ? 0 : radius.md, marginBottom: pinned ? 0 : space.md, backgroundColor: color.field }} />;
}
let SITE = 'https://carmacars.ca';
/** The site's address for pictures with a path only (set once from the app's config). */
export function setSite(url: string | undefined | null) { if (url) SITE = url.replace(/\/$/, ''); }
const siteOf = (_: ScreenCtx) => SITE;

/** A link drawn as a block: a button when the kit says so, otherwise a pressable box (a tile, a card). */
function LinkBlock({ href, kids, cls, css, grid }: { href: string; kids: SNode[]; cls: string[]; css?: unknown; grid?: ReactNode }) {
  const ctx = useScreen();
  if (grid) return <Pressable accessibilityRole="link" onPress={() => ctx.open(href)} style={({ pressed }) => [{ alignSelf: 'stretch' }, pressed && { opacity: 0.7 }]}>{grid}</Pressable>;
  if (cls.some((c) => c === 'btn' || c.startsWith('btn--'))) return <ScreenButton label={textOf(kids)} cls={cls} onPress={() => ctx.open(href)} style={s.smallBtn} />;
  return <Pressable accessibilityRole="link" onPress={() => ctx.open(href)} style={({ pressed }) => [s.loneLink, ...(css ? [css as ViewStyle] : boxStyle(cls)), pressed && { opacity: 0.7 }]}><Nodes nodes={kids} /></Pressable>;
}
const CHOSEN = /^\[aria-(current=page|pressed=true|selected=true|checked=true)\]$/;
export const variantOf = (cls: string[]): 'primary' | 'dark' | 'outline' | 'ghost' | 'danger' =>
  // a button that shows the choice already made is black, as on the site (ui-kit.css, REQ-1441): red is for the next action
  (cls.includes('btn--primary') || cls.includes('btn--red')) && cls.some((c) => CHOSEN.test(c)) ? 'dark' : cls.includes('btn--primary') || cls.includes('btn--red') ? 'primary' : cls.includes('btn--dark') || cls.includes('btn--black') ? 'dark' : cls.includes('btn--danger') ? 'danger' : cls.includes('btn--link') ? 'ghost' : 'outline';
/** The kit's small buttons sit in a row and keep their width. */
export const smallBtnStyle: ViewStyle = { minHeight: TOUCH, alignSelf: 'flex-start', marginBottom: 0 };

// ---------------------------------------------------------------- GET forms (search, filters, date ranges)
type FormState = { /** it has a date field: its buttons stand level with the date's box */ dates: boolean; values: Record<string, string>; set: (k: string, v: string) => void; submit: () => void } | null;
const FormCtx = createContext<FormState>(null);

/** The one box a form asks for, when it asks for no more than words to look for. */
function onlySearch(n: SNode): boolean {
  const found: SNode[] = [];
  const visit = (k: SNode): void => {
    if (k.t === 'c') { found.push(k); return; }
    if (k.t !== 'el') return;
    if (['input', 'select', 'textarea'].includes(k.tag) && k.a?.type !== 'hidden' && k.a?.type !== 'submit') found.push(k);
    k.kids.forEach(visit);
  };
  visit(n);
  const f = found[0];
  return found.length === 1 && f?.t === 'el' && f.tag === 'input' && f.a?.name === 'q';
}
function GetForm({ n }: { n: SNode }) {
  const ctx = useScreen();
  // the system's search field in the bar is this form already
  const inBar = !!useHead(useRoute().key).field && SYSTEM_BAR && onlySearch(n);
  const tail = useTail();
  const init = useMemo(() => formStart(n), [n]);
  const [values, setValues] = useState(init);
  const a = n.t === 'el' ? n.a ?? {} : {};
  const method = String(a.method ?? 'get').toLowerCase();
  const action = typeof a.action === 'string' ? a.action : ctx.path.split('?')[0]!;
  const act = usePortalAct();
  const { signOut } = useApp();
  const [said, setSaid] = useState<string | null>(null);
  const sending = useRef(false);
  /** a form the page's server action saves: sent once, then the page it answers with */
  const send = async () => {
    if (sending.current) return;
    sending.current = true; setSaid(null);
    try {
      if (a['data-action'] === 'signOut') { await signOut(); return; }
      const r = await act<{ next: string | null }>('fn', 'common.formAction', { action: JSON.parse(String(a['data-bound'])), values });
      if (!r.ok) setSaid(r.message); else if (r.data.next) ctx.open(r.data.next); else ctx.reload();
    } finally { sending.current = false; }
  };
  const submit = () => {
    if (a['data-action']) { void send(); return; }
    const q = formQuery(values);
    ctx.open(q ? `${action}?${q}` : action);
  };
  if (inBar && method === 'get') return null;
  if (method !== 'get') return <View style={[...boxStyle(classes(n)), tail ? null : s.noGap]}><Nodes nodes={n.t === 'el' ? n.kids : []} /></View>;
  const hasDate = (k: SNode): boolean => (k.t === 'c' && /DateInput/.test(k.c)) || (k.t !== 'text' && !!k.kids?.some(hasDate));
  const dates = hasDate(n);
  const set = (k: string, v: string) => setValues((o) => withValue(o, k, v));
  // the Admin slices' fields (DateInput, QuickRange) give their values to the same form
  return <FormCtx.Provider value={{ dates, values, set, submit }}><AreaForm.Provider value={{ set, submit }}><View style={[s.form, ...boxStyle(classes(n)), tail ? null : s.noGap]}><Nodes nodes={n.t === 'el' ? n.kids : []} />{said ? <Notice tone="bad">{said}</Notice> : null}</View></AreaForm.Provider></FormCtx.Provider>;
}
/** A form field's value and change, inside a GET form; null outside one. */
export const useFormField = (name: string | undefined): { value: string; set: (v: string) => void; submit: () => void } | null => {
  const f = useContext(FormCtx);
  if (!f || !name) return null;
  return { value: f.values[name] ?? '', set: (v) => f.set(name, v), submit: f.submit };
};

/** A head's buttons in their sideways row. On a phone a sentence with links in it ("Authorized vs billed: CSV PDF") stands
 *  under them on lines of its own: in the row its words were cut at the screen's edge. */
const isWords = (k: SNode) => k.t === 'el' && k.tag === 'span' && !isButton(k) && k.kids.some((x) => x.t === 'text' && x.v.trim()) && k.kids.some((x) => { const h = asHost(x); return h.t === 'el' && h.tag === 'a'; });
/** A page head's own buttons stand in the screen's bar (REQ-1323): the main one in sight, the others in its menu. What is
 *  no plain button (a switch, a date, a sentence with links) stays on the page. */
const ACT = 'features/admin/Act.tsx#Act';
const isLink = (k: SNode) => { const h = asHost(k); return h.t === 'el' && h.tag === 'a' && typeof h.a?.href === 'string' && !!textOf(h.kids).trim(); };
function HeadActs({ acts }: { acts: SNode[] }) {
  const isMain = (k: SNode) => (k.t === 'c' && k.p.variant === 'primary') || classes(asHost(k)).includes('btn--primary');
  const main = acts.find((k) => isMain(k) && (isLink(k) || (k.t === 'c' && k.c === ACT)));
  const stay = acts.filter((k) => !isLink(k) && !(k.t === 'c' && k.c === ACT));
  return <>{acts.map((k, i) => (isLink(k) ? <BarLink key={i} n={k} main={k === main} /> : stay.includes(k) ? null : <InBar.Provider key={i} value={k === main ? 'primary' : 'page'}><Nodes nodes={[k]} /></InBar.Provider>))}{stay.length ? <Acts acts={stay} /> : null}</>;
}
function BarLink({ n, main }: { n: SNode; main: boolean }) {
  const ctx = useScreen();
  const h = asHost(n) as Extract<SNode, { t: 'el' }>;
  const label = textOf(h.kids).trim().replace(/^\+\s*/, '');
  useBarAct(main ? 'primary' : 'page', { label, ...lookOf(label), onPress: () => ctx.open(String(h.a!.href)) } as BarItem);
  return null;
}
/** The page's own search box, unless the bar has the list's search field already. */
function HeadForms({ forms }: { forms: SNode[] }) {
  const h = useHead(useRoute().key);
  return h.field ? null : <View style={{ width: '100%' }}><Nodes nodes={forms} /></View>;
}
function Acts({ acts }: { acts: SNode[] }) {
  const { width } = useWindow();
  const words = width < 768 ? acts.filter(isWords) : [];
  const row = words.length ? acts.filter((k) => !words.includes(k)) : acts;
  return <>{row.length === 1 ? <View style={s.oneAct}><Nodes nodes={row} /></View> : row.length ? <ActRow><Nodes nodes={row} /></ActRow> : null}{words.length ? <View style={{ width: '100%' }}><Nodes nodes={words} /></View> : null}</>;
}

/** The row fades out in the colour it stands on (a white fade cut the buttons on the To do's black panel). */
function ActRow({ children }: { children: ReactNode }) {
  const tail = useTail();
  const black = useOnDark() === 'black';
  return <FadeRow style={[s.actRow, { marginBottom: black ? 0 : tail }]} contentContainerStyle={s.actRowIn} {...(black ? { tint: color.black } : {})}>{children}</FadeRow>;
}

/** A box or a round choice inside its <label>: one control with its words, pressed anywhere on it, as on the site. */
/** The site draws this box as its on/off switch (motion-kit.css input.switch). */
const isSwitch = (n: SNode) => (n.t === 'el' && n.a?.role === 'switch') || classes(n).includes('switch');
function Tick({ input, label }: { input: SNode; label: string }) {
  const a = input.t === 'el' ? input.a ?? {} : {};
  const value = String(a.value ?? 'on');
  const bulk = a.form === BULK_FORM;
  const f = useFormField(bulk || typeof a.name !== 'string' ? undefined : a.type === 'radio' ? a.name : tickKey(a.name, a.value));
  // a lead card's tick belongs to the bulk bar above the list (clients/leads/BulkAssign.tsx), outside this form
  if (bulk) return <LeadPick id={value} label={label} />;
  if (a.type === 'radio') return <Chip label={label} on={f?.value === value} onPress={() => f?.set(value)} />;
  return <Check sw={isSwitch(input)} label={label} on={!!f?.value} onChange={(on) => f?.set(on ? value : '')} />;
}

function Input({ n }: { n: SNode }) {
  const a = n.t === 'el' ? n.a ?? {} : {};
  const name = typeof a.name === 'string' ? a.name : undefined;
  const kind = String(a.type ?? (n.t === 'el' ? n.tag : 'text'));
  const f = useFormField(name && kind === 'checkbox' ? tickKey(name, a.value) : name);
  if (kind === 'hidden' || kind === 'submit') return kind === 'submit' && f ? <Button label={String(a.value ?? 'Search')} variant="outline" onPress={f.submit} /> : null;
  const label = String(a['aria-label'] ?? a.placeholder ?? a.title ?? '');
  if (n.t === 'el' && n.tag === 'select') {
    const opts: Array<[string, string]> = [];
    const visit = (k: SNode) => { if (k.t !== 'el') return; if (k.tag === 'option') opts.push([String(k.a?.value ?? textOf(k.kids)), textOf(k.kids)]); else k.kids.forEach(visit); };
    n.kids.forEach(visit);
    const cur = f?.value ?? String(a.value ?? '');
    // many choices, or long ones, open as a list; a few short ones stand as chips
    if (opts.length > 5 || opts.some(([, l]) => l.length > 24)) return <View style={{ marginBottom: space.md }}><Picker label={label || 'Choose'} value={cur} options={opts} onChange={(v) => f?.set(v)} compact /></View>;
    return <Wrap style={{ marginBottom: space.md }}>{opts.map(([v, l]) => <Chip key={v} label={l} on={cur === v} onPress={() => { f?.set(v); }} />)}</Wrap>;
  }
  if (kind === 'checkbox') return <Check sw={isSwitch(n)} label={label} on={!!f?.value} onChange={(on) => f?.set(on ? String(a.value ?? 'on') : '')} />;
  return (
    <TextInput accessibilityLabel={label} placeholder={String(a.placeholder ?? label)} placeholderTextColor={color.muted} value={f?.value ?? String(a.value ?? '')} editable={!!f}
      onChangeText={(v) => f?.set(v)} onSubmitEditing={() => f?.submit()} returnKeyType={kind === 'search' ? 'search' : 'done'}
      keyboardType={kind === 'number' ? 'numeric' : kind === 'email' ? 'email-address' : kind === 'tel' ? 'phone-pad' : 'default'}
      autoCapitalize={kind === 'email' || kind === 'search' ? 'none' : 'sentences'} multiline={n.t === 'el' && n.tag === 'textarea'} style={s.input} />
  );
}

/** Where a button of a portal page sits decides how it looks in the app (Dec 12 design pass, one rule for every page):
 *  - a page's own actions (its head row): small flat buttons, the primary one filled;
 *  - inside a card or a list row: a red text action, never a filled button (a screen had ten red pills);
 *  - elsewhere: the kit's flat button (the 3D ledge stays for the app's own screens). */
export function ScreenButton({ label, cls, onPress, disabled, style, textStyle }: { label: string; cls: string[]; onPress: () => void; disabled?: boolean; style?: StyleProp<ViewStyle>; textStyle?: StyleProp<TextStyle> }) {
  const place = useButtonPlace();
  const dark = useOnDark();
  const v = variantOf(cls);
  if (place === 'row' || place === 'hero') return <Button label={label} {...rowLook(place, v === 'primary')} size="sm" flat onPress={onPress} disabled={disabled} />;
  // the kit's word button (.btn--link) stands level with the words around it, with no space of a box on its sides
  if (cls.includes('btn--link') && !dark) return <Button label={label} variant="text" flat onPress={onPress} disabled={disabled} textStyle={{ color: disabled ? color.muted : color.ink }} />;
  if (place === 'card' && isSecond(v, cls)) return <Button label={label} variant="outline" flat size="sm" onPress={onPress} disabled={disabled}
    style={[s.secondInCard, dark ? ON_DARK.outline : null]} textStyle={dark ? ON_DARK.text : undefined} />;
  if (place === 'card' && v !== 'danger') return <Button label={label} variant="text" flat onPress={onPress} disabled={disabled} textStyle={dark ? ON_DARK.text : undefined} />;
  // a page's own actions: the app's colours, not the site's (a white ghost button made for a dark panel vanished on grey);
  // on a black or red panel the outline and its words turn white, and a red button on a red panel turns white
  if (place === 'head') return <Button label={label} variant={v === 'primary' || v === 'danger' ? v : 'outline'} flat size="sm" onPress={onPress} disabled={disabled}
    style={[{ alignSelf: 'flex-start', marginBottom: 0 }, dark && v !== 'primary' && v !== 'danger' ? ON_DARK.outline : null, dark === 'red' && v === 'primary' ? ON_DARK.fill : null]}
    textStyle={dark && v !== 'primary' && v !== 'danger' ? ON_DARK.text : dark === 'red' && v === 'primary' ? ON_DARK.fillText : undefined} />;
  return <Button label={label} variant={v} flat size={cls.includes('btn--sm') ? 'sm' : 'md'} onPress={onPress} disabled={disabled} style={style} textStyle={textStyle} />;
}

const ON_DARK = { outline: { borderColor: 'rgba(255,255,255,0.7)' }, text: { color: color.white }, fill: { backgroundColor: color.white }, fillText: { color: color.black } } as const;

/** A host button: inside a GET form it sends the form; elsewhere it is the page's words only (its work runs on the site). */
function HostButton({ n, m, inRow, mid, even }: { mid?: boolean; n: SNode; m?: Match | null; inRow?: boolean; even?: boolean }) {
  const ctx = useScreen();
  const f = useContext(FormCtx);
  const cls = classes(n);
  const label = textOf(n.t === 'el' ? n.kids : []);
  const href = n.t === 'el' ? n.a?.href : undefined;
  // the kit's button, in the colours and size the site's CSS gives it in this place (a ghost button on a dark card is white)
  const v = m?.v ?? {}; const t = m?.t ?? {};
  const look: ViewStyle = { ...(v.backgroundColor ? { backgroundColor: v.backgroundColor } : {}), ...(v.borderColor ? { borderColor: v.borderColor, borderWidth: typeof v.borderWidth === 'number' ? v.borderWidth : 1.5 } : {}) };
  // in a row of buttons the words get the room (three of the site's buttons fit one line at 375 px, as on the site)
  const style = [cls.includes('btn--sm') ? s.smallBtn : null, look, inRow ? s.shrink : null, inRow ? { paddingHorizontal: space.md } : null, even ? s.even : null, inRow && !even ? (f?.dates ? { alignSelf: 'flex-end' as const, marginBottom: space.md } : { alignSelf: mid ? 'center' as const : 'flex-start' as const }) : null];
  const textStyle: TextStyle = { ...(t.color ? { color: t.color } : {}), ...(typeof t.fontSize === 'number' ? { fontSize: t.fontSize } : {}) };
  // the style guide's samples are shown as they are, whatever the place: nothing to press
  if (n.t === 'el' && n.a?.['data-state'] === 'sample') return <Button label={label} variant={cls.includes('btn--quiet') ? 'ghost' : variantOf(cls)} flat size={cls.includes('btn--sm') ? 'sm' : 'md'} disabled={n.a.disabled !== undefined} onPress={() => undefined} style={s.secondInCard} />;
  if (typeof href === 'string') return <ScreenButton label={label} cls={cls} onPress={() => ctx.open(href)} style={style} textStyle={textStyle} />;
  return <ScreenButton label={label} cls={cls} disabled={!f} onPress={() => f?.submit()} style={style} textStyle={textStyle} />;
}

/** A client component with no native counterpart: its inner content if it has any, else nothing. A development build
 *  marks the gap; a store build never shows a placeholder or a website button (Dec 12: a dashed "Open on carmacars.ca"
 *  box floated over the To do). */
function Missing({ id, kids }: { id: string; kids?: SNode[] }) {
  if (kids?.length) return <Nodes nodes={kids} />;
  if (!__DEV__) return null;
  return (
    <View style={s.missing} testID="screen-missing" nativeID={`missing:${id}`}>
      <Small>{`No native part for ${id}.`}</Small>
    </View>
  );
}

/** Props the page passed as drawn elements arrive as { $nodes } (server/mobile/screen.ts): drawn here, at any depth. */
function drawProps(v: unknown, depth = 0): unknown {
  if (depth > 6 || !v || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map((x) => drawProps(x, depth + 1));
  const o = v as Record<string, unknown>;
  if (Array.isArray(o.$nodes)) return <Nodes nodes={o.$nodes as SNode[]} />;
  return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, drawProps(x, depth + 1)]));
}

/** The whole page. */
/** The page's own background (the portal frame's .adm is grey): the first element near the top that sets one. */
function pageBackground(nodes: SNode[], depth = 0): string | undefined {
  for (const n of nodes) {
    if (n.t === 'el') { const bg = matchCss(n.tag, classes(n)).v.backgroundColor; if (typeof bg === 'string') return bg; }
    if (depth < 3 && (n.t === 'el' || n.t === 'c') && n.kids?.length) { const bg = pageBackground(n.kids, depth + 1); if (bg) return bg; }
  }
  return undefined;
}
/** A page drawn edge to edge: the site's own frame gives the gutters, and its background fills the screen to the bottom. */
export function ScreenNodes({ nodes, ctx, page = false }: { nodes: SNode[]; ctx: ScreenCtx; /** the whole page (fills the screen) */ page?: boolean }) {
  const bg = useMemo(() => (page ? pageBackground(nodes) : undefined), [nodes, page]);
  // REQ-853: the website's rules for this window's width (an iPad, split view, a spanned dual screen); a new width
  // styles the page again with that width's rules
  const { width } = useWindow();
  setCssWidth(width);
  const w = cssWidthFor(width);
  // the page is styled again, never thrown away: a key of the width here closed an open conversation and emptied a half
  // filled form each time the phone was folded, opened or turned (REQ-1323). A new chain is a new place for every match.
  const above = useScope();
  const scope = useMemo(() => ({ ...above, chain: [...above.chain] }), [above, w]); // eslint-disable-line react-hooks/exhaustive-deps
  // room at the bottom for the floating Phone button and call chips (overlay.tsx)
  const room = useContext(FloatRoom);
  return <ScreenProvider ctx={ctx}><ScopeCtx.Provider value={scope}>{page ? <View style={{ flexGrow: 1, backgroundColor: bg, paddingBottom: room }}><Nodes nodes={nodes} /></View> : <Nodes nodes={nodes} />}</ScopeCtx.Provider></ScreenProvider>;
}
export { Notice };

const s = StyleSheet.create({
  anchorMark: { position: 'absolute', top: 0, left: 0, width: 0, height: 0 },
  tightLink: { maxWidth: '100%', justifyContent: 'center', ...tapRoom(20) },
  secondInCard: { alignSelf: 'flex-start', marginBottom: space.sm },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 6, rowGap: 4 },
  pill: { maxWidth: '100%', borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 3 },
  track: { height: 6, borderRadius: 3, minWidth: 80, overflow: 'hidden', backgroundColor: color.track },
  loneLink: { minHeight: 44, maxWidth: '100%', justifyContent: 'center' },
  noGap: { marginBottom: 0 },
  plain: { textDecorationLine: 'none' },
  // REQ-1144: a link the website underlines (.link, "Only this car"): plain words did not look tappable
  linkLine: { textDecorationLine: 'underline', textDecorationColor: color.red },
  oneAct: { flexDirection: 'row', alignSelf: 'stretch' },
  sheet: { backgroundColor: color.white, borderRadius: 12 },
  values: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 6, rowGap: 4 },
  linkRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 16 },
  shrink: { flexShrink: 1, minWidth: 0 },
  even: { flexGrow: 1, flexBasis: 0, minWidth: 0 },
  gridCell: { flexGrow: 1 },
  // links read as the app's tint colour, as iOS draws them (no web underline)
  link: { color: color.ink, textDecorationLine: 'underline', textDecorationColor: color.red },
  head: { marginBottom: space.sm },
  p: { marginBottom: space.sm },
  actRow: { flexGrow: 0 },
  actRowIn: { gap: space.sm, alignItems: 'center' },
  headBox: { marginBottom: space.lg, gap: space.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' },
  card: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line, backgroundColor: color.white, padding: space.lg, marginBottom: space.md, shadowColor: color.black, shadowOpacity: 0.1, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  cardHead: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: space.sm, marginBottom: space.sm },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.md },
  tile: { flexGrow: 1, width: '45%', borderRadius: radius.md, borderWidth: 1, borderColor: color.line, padding: space.md, backgroundColor: color.white, gap: 2 },
  note: { borderRadius: radius.md, padding: space.md, backgroundColor: color.field, marginBottom: space.md },
  empty: { padding: space.lg, alignItems: 'center' },
  emptyRow: { flexDirection: 'row', gap: space.md },
  emptyMark: { width: 28, height: 28, borderRadius: 14, backgroundColor: color.track, alignItems: 'center', justifyContent: 'center' },
  hr: { height: StyleSheet.hairlineWidth, backgroundColor: color.line, marginVertical: space.md },
  rowCard: { borderRadius: 12, paddingHorizontal: space.lg, paddingVertical: space.md, marginBottom: space.sm, backgroundColor: color.white, borderWidth: StyleSheet.hairlineWidth, borderColor: color.hair },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 28, marginBottom: 2 },
  rowTitle: { fontFamily: font.semi, fontSize: 17, lineHeight: 22, color: color.ink },
  rowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.hair, paddingVertical: 8 },
  rowMore: { minHeight: TOUCH, justifyContent: 'center', marginTop: -2, marginBottom: -4 },
  tRow: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  tCell: { width: 150, paddingVertical: space.sm, paddingHorizontal: space.md },
  cell: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md, paddingVertical: 4, alignItems: 'flex-start' },
  cellLabel: { flexShrink: 0, maxWidth: '45%' },
  details: { flexShrink: 1, minWidth: 0, borderRadius: radius.md, borderWidth: 1, borderColor: color.line, paddingHorizontal: space.md },
  summary: { minHeight: TOUCH, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  form: { gap: space.sm, marginBottom: space.md },
  input: { minHeight: TOUCH, borderRadius: radius.sm, fontFamily: font.text, borderWidth: 1.5, borderColor: color.line, backgroundColor: color.field, paddingHorizontal: space.md, fontSize: 16, color: color.ink, marginBottom: space.sm },
  smallBtn: { minHeight: btn.height.sm, alignSelf: 'flex-start', marginBottom: 0 },
  missing: { borderRadius: radius.md, borderWidth: 1, borderStyle: 'dashed', borderColor: color.line, padding: space.md, marginBottom: space.md, gap: space.xs }
});
