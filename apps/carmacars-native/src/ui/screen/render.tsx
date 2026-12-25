import { useReducedMotion } from '@/ui/motion';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import type { SNode } from '../../shared.ts';
import { btn, color, font, radius, space, TOUCH, type } from '@/theme';
import { Badge, Button, Check, Chip, Glow, Notice, Small, Wrap } from '@/ui/kit';
import { useLayout } from '@/ui/layout';
import { classes, clientFor, textOf, type ScreenCtx } from './registry';
import { FadeRow, useFadeFocus } from '@/ui/fade-row';
import { FloatRoom } from './overlay';
import { SLICE2_CLIENTS } from '@/ui/clients';
import { FormCtx as AreaForm, ScreenCtx as AreaScreen } from '@/ui/clients/common/parts';
import { SLICE5_CLIENTS } from '@/ui/clients/slice5';
import { SLICE3_CLIENTS } from '@/ui/clients/slice3';
import { Part } from '@/ui/problem';
import { useCarKeeps } from '@/ui/clients/common/car-filter';
import type { ClientComp } from '@/ui/clients/types';
import Svg, { Circle, Ellipse, G, Line, Path, Polygon, Polyline, Rect } from 'react-native-svg';
import { sortItems, type SortValues } from '@/ui/clients/common/rules';
import { useSortOf, type SortOf } from './sorts';
import { useButtonPlace, useOnDark } from './place';
import { GLOW, RED_PANEL } from './app-skin';
import { formQuery, formStart, tickKey } from '@/logic/get-form';
import { AnchorCtx, useAnchor } from './anchors';
import { Icon as KitIcon } from '@/ui/icons';
import { cssWidthFor, headingInherit, matchCss, rawStyles, ScopeCtx, setCssWidth, textOut, useScope, type Match } from './css';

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

/** True when a node is drawn inside a line of text. */
export function isInline(n: SNode): boolean {
  if (n.t === 'text') return true;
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
  const lone = (r: SNode[]): TextStyle => { const e = r.filter((n) => n.t !== 'text' || n.v.trim()); const n = e[0]; return e.length === 1 && n?.t === 'el' ? textOut(text ?? scope.text, matchCss(n.tag, classes(n), scope.chain).t) : text ?? textOut(scope.text); };
  // REQ-1039: a link that stands alone on its line (a car's name in a list, "My hours", a footer link) gets the whole
  // 44 pt line as its tap area (Apple's smallest target); a link inside a sentence stays part of the sentence
  // (several links with only separators between them, "Townhall Wed 6:30 p.m. · Call", become a row of such links)
  // a link is the site's <a> or its Link component (a client node with an href)
  const hrefOf = (n: SNode): string | null => (n.t === 'el' && n.tag === 'a' && typeof n.a?.href === 'string' ? n.a.href : n.t === 'c' && typeof (n.p as Record<string, unknown>)?.href === 'string' ? String((n.p as Record<string, unknown>).href) : null);
  const isLink = (n: SNode) => hrefOf(n) !== null;
  const para = (r: SNode[], key: string): ReactNode => {
    const e = r.filter((n) => n.t !== 'text' || n.v.trim());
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
    const txt = <Text key={a ? undefined : key} style={[type.body, lone(r), scope.row ? s.shrink : null]}>{r.map((n, i) => <Inline key={i} n={n} />)}</Text>;
    return a ? <Pressable key={key} accessibilityRole="link" onPress={() => ctx.open(hrefOf(a)!)} style={[s.loneLink, scope.row ? s.shrink : null]}>{txt}</Pressable> : txt;
  };
  const flush = () => {
    if (scope.container && !inText) { run.forEach((n, i) => { if (n.t !== 'text' || n.v.trim()) out.push(para([n], `c${out.length}-${i}`)); }); run = []; return; }
    if (inText) out.push(...run.map((n, i) => <Inline key={`i${out.length}-${i}`} n={n} />));
    else if (run.some((n) => n.t !== 'text' || n.v.trim())) out.push(para(run, `t${out.length}`));
    run = [];
  };
  for (const n0 of nodes ?? []) {
    const n = asHost(n0);
    if (n.t !== 'text' && (hidden(n) || (n.t === 'el' && SKIP.has(n.tag)))) continue;
    // a span the site's CSS makes a box (display block, flex or grid) is drawn as one
    if (n.t === 'el' && n.tag === 'svg') { flush(); out.push(<Icon key={`s${out.length}`} n={n} />); continue; }
    const boxy = n.t === 'el' && (() => { const m = matchCss(n.tag, classes(n), scope.chain); return m.hide || m.h.block || m.h.flex || m.h.grid; })();
    if (isInline(n) && !boxy) { run.push(n); if (scope.container) flush(); }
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

function Inline({ n: n0 }: { n: SNode }) {
  const ctx = useScreen();
  const count = useContext(CountCtx);
  const n = asHost(n0);
  if (n.t === 'text') {
    if (count && /\d/.test(n.v) && (count.node ?? (count.node = n0)) === n0) return <CountText v={n.v} />;
    return <>{n.v}</>;
  }
  if (n.t === 'c') { const C = clientFor(n.c)!; return <Part key={n.c} id={n.c} inline><C p={n.p} kids={n.kids} ctx={ctx} /></Part>; }
  if (n.tag === 'br') return <>{'\n'}</>;
  return <InlineEl n={n} />;
}

function InlineEl({ n }: { n: Extract<SNode, { t: 'el' }> }) {
  const ctx = useScreen();
  const scope = useScope();
  const m = matchCss(n.tag, classes(n), scope.chain);
  if (m.hide) return null;
  const st = [inlineStyle(n), textOut(m.t)];
  if (n.tag === 'a' && typeof n.a?.href === 'string') {
    const href = n.a.href;
    return <Text accessibilityRole="link" style={[st, s.link]} onPress={() => ctx.open(href)}>{n.kids.map((k, i) => <Inline key={i} n={k} />)}</Text>;
  }
  // a chip keeps its colour in a line too: its white words stood on the card's white ("Coverage: not chosen yet", staff booking)
  const fill = typeof m.v.backgroundColor === 'string' && m.v.backgroundColor !== 'transparent' ? m.v.backgroundColor : undefined;
  if (fill) return <Text style={[st, { backgroundColor: fill }]}>{'\u00A0'}{n.kids.map((k, i) => <Inline key={i} n={k} />)}{'\u00A0'}</Text>;
  // a small label after words has its margin on the site; in a line of text that is a space ("the carsample photos")
  return <Text style={st}>{n.tag === 'small' || classes(n).includes('adm-flag') ? ' ' : null}{n.kids.map((k, i) => <Inline key={i} n={k} />)}</Text>;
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
  const m0 = el ? matchCss(el.tag, cls, parent.chain) : null;
  // custom properties set here (and above) give the colours of declarations that read them
  const vars = useMemo(() => (m0 && Object.keys(m0.set).length ? { ...parent.vars, ...m0.set } : parent.vars ?? {}), [m0, parent.vars]);
  const m = useMemo(() => { if (!m0 || !Object.keys(m0.raw).length) return m0; const r = rawStyles(m0.raw, vars); return { ...m0, v: { ...m0.v, ...r.v }, t: { ...m0.t, ...r.t } }; }, [m0, vars]);
  const scope = useMemo(() => (el && m ? { vars, chain: [...parent.chain, { tag: el.tag, cls }], text: { ...parent.text, ...m.t }, parentText: parent.text, row: m.v.flexDirection === 'row', fixedH: typeof m.v.height === 'number', container: !!(m.h.flex || m.h.grid), even: !!(m.h.grid && m.h.autocol), cell: !!(parent.cell && m.h.grid && (m.h.cols ?? 1) <= 1 && !m.h.tracks && el.kids.filter((k) => k.t !== 'text' || k.v.trim()).length === 1) } : parent), [parent, el, m, vars]);
  const counted = useMemo(() => (el && el.a?.['data-count'] !== undefined ? { node: null as SNode | null } : null), [el]);
  if (m?.hide) return null;
  // CSS resolves a percentage height (or min-height) against a parent of no set height as auto; Yoga resolves it against the scroll
  // view and drew the To do tiles thousands of points tall and blank (Abbas Dec 12 19:24Z). Kept only where the parent
  // has a fixed height (a bar's fill) or the part is placed absolutely.
  const pct = (x: unknown) => typeof x === 'string' && x.endsWith('%');
  const loose = !!m && !parent.fixedH && m.v.position !== 'absolute' && (pct(m.v.height) || pct(m.v.minHeight));
  const mh = loose ? { ...m, v: { ...m.v, ...(pct(m.v.height) ? { height: undefined } : {}), ...(pct(m.v.minHeight) ? { minHeight: undefined } : {}) } } : m;
  const body = <ScopeCtx.Provider value={scope}><BlockInner n={n} m={mh} inRow={parent.row} even={!!parent.even} cell={!!parent.cell} /></ScopeCtx.Provider>;
  const inner = counted ? <CountCtx.Provider value={counted}>{body}</CountCtx.Provider> : body;
  // a part with an id is where the page's #id links jump to (a Finance tile's "#deposits-back"), as on the site
  const id = el && typeof el.a?.id === 'string' && el.a.id ? el.a.id : null;
  // a card's heading holds the id inside its head row: a mark beside it, which takes no room there
  if (id && parent.row) return /^h[1-6]$/.test(el!.tag) ? <><AnchorPart id={id} mark />{inner}</> : inner;
  return id ? <AnchorPart id={id}>{inner}</AnchorPart> : inner;
}
function AnchorPart({ id, mark, children }: { id: string; mark?: boolean; children?: ReactNode }) {
  const ref = useAnchor(id);
  return <View ref={ref} collapsable={false} style={mark ? s.anchorMark : null}>{children}</View>;
}

function BlockInner({ n, m, inRow, even, cell }: { n: SNode; m: Match | null; inRow: boolean; even: boolean; cell: boolean }) {
  const ctx = useScreen();
  const scope = useScope();
  if (n.t === 'text') return null;
  if (n.t === 'c') {
    // the site's own filter form (dates, methods, reports): a GET form here too, or its button has nothing to send
    if (n.c === 'components/GetForm.tsx#GetForm') return <GetForm n={{ t: 'el', tag: 'form', a: n.p as Record<string, never>, kids: n.kids ?? [] }} />;
    const C = clientFor(n.c);
    if (C) return <Part key={n.c} id={n.c}><C p={n.p} kids={n.kids} ctx={ctx} /></Part>;
    // the area maps of the Admin slices (src/ui/clients): children arrive already drawn
    const A = AREA_CLIENTS[n.c];
    // REQ-1281: an element, never a call: called, its hooks belonged to the place on the page, so a tab or filter that put
    // another part in that place changed the number of hooks and closed the app
    if (A) return <AreaScreen.Provider value={ctx}><Part key={n.c} id={n.c}><A p={drawProps(n.p) as Record<string, unknown>} kids={n.kids?.length ? <Nodes nodes={n.kids} /> : undefined} ctx={ctx} /></Part></AreaScreen.Provider>;
    return <Missing id={n.c} kids={n.kids} />;
  }
  const c = classes(n);
  const tag = n.tag;
  // a page's own actions: one row that scrolls sideways, never three rows of buttons (REQ-998 design pass: Cars had six)
  if (c.some((x) => ACTION_ROWS.includes(x))) return (
    <ActRow><Nodes nodes={n.kids} /></ActRow>
  );
  // a grid cell fills its row's height, as CSS grid stretches it (the To do tiles stood at uneven heights)
  // a flex item shrinks to its row as CSS's flex-shrink: 1 does, class or no class (Dec 12: the Bookings head's
  // unclassed <div> took its lead's full width and ran the words off the screen)
  const fit = [inRow ? s.shrink : null, even ? s.even : null, cell ? s.gridCell : null];
  const css = m && m.any ? [m.v, ...fit] : null;
  const tick = tag === 'label' ? n.kids.find((k) => k.t === 'el' && k.tag === 'input' && (k.a?.type === 'checkbox' || k.a?.type === 'radio')) : undefined;
  if (tick) return <Tick input={tick} label={textOf(n.kids).trim()} />;
  if (isButton(n)) return <HostButton n={n} m={m} inRow={inRow} even={even} />;
  if (c.includes('adm-b')) return <Badge label={textOf(n.kids)} tone={c.includes('adm-b--red') ? 'red' : c.includes('adm-b--light') || c.includes('adm-b--grey') || c.includes('adm-b--wait') ? 'muted' : 'dark'} />;
  if (c.includes('adm-filters') || c.includes('adm-tabs') || c.includes('lf__chips') || c.includes('pt-tabs')) return <Chips n={n} />;
  if (tag === 'table') return <TableCards n={n} />;
  if (c.includes('pu-ring')) return <Ring n={n} />;
  // a list or term list the site lays out itself (a grid, a row, no bullets) is drawn as those boxes, as on the site
  const laidOut = !!m && (m.h.nolist || m.h.grid || m.h.flex);
  if (tag === 'dl' && !laidOut) return <Kv n={n} />;
  if ((tag === 'ul' || tag === 'ol') && !laidOut) return <List n={n} ordered={tag === 'ol'} />;
  if (tag === 'details') return <Details n={n} />;
  if (tag === 'img') return <Img n={n} />;
  if (tag === 'hr') return <View style={s.hr} />;
  if (tag === 'form') return <GetForm n={n} />;
  if (tag === 'input' || tag === 'select' || tag === 'textarea') return <Input n={n} />;
  if (/^h[1-6]$/.test(tag)) {
    const lvl = c.includes('d1') || c.includes('d2') ? 1 : c.includes('d3') ? 1 : c.includes('d4') ? 3 : Number(tag[1]);
    return <Text accessibilityRole="header" style={[lvl <= 1 ? type.h1 : lvl === 2 ? type.h2 : type.h3, s.head, headingInherit(scope.parentText), textOut(m?.t), css ? { marginTop: m!.v.marginTop, marginBottom: m!.v.marginBottom } : null]}><Nodes nodes={n.kids} inText /></Text>;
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
    return <View style={[s.p, css ?? fit]}><Nodes nodes={n.kids} text={textOut(tx, scope.text)} /></View>;
  }
  if (tag === 'a') return <LinkBlock href={String(n.a?.href ?? '')} kids={n.kids} cls={c} css={css} />;
  const hand = c.includes('muted') ? { color: color.muted } : c.includes('small') ? type.small : undefined;
  const text = hand ? textOut(hand, scope.text) : undefined;
  if (m && m.h.swipe) return <SwipeRow each={m.h.swipe} style={css} kids={n.kids} />;
  if (m && m.h.grid && m.h.tracks) return <TrackGrid tracks={m.h.tracks} style={css} kids={n.kids} />;
  if (m && m.h.grid && (m.h.cols ?? 1) > 1) return <Grid cols={m.h.cols!} style={css} kids={n.kids} />;
  // the dark hero panels' red corner glow, which the site draws with ::before (admin-ui.css .adm-today)
  // drawn only where the app's own skin asks for it (app-skin.ts GLOW, RED_PANEL): the site's CSS gradients are not drawn
  const glow = m?.h.gradient === GLOW ? 'corner' : m?.h.gradient === RED_PANEL ? 'red' : null;
  return <View style={[css ?? [boxStyle(c), ...fit], glow && { overflow: 'hidden' }]}>{glow ? <Glow id={`glow-${c[0] ?? 'panel'}`} tone={glow} /> : null}<Nodes nodes={n.kids} text={text} /></View>;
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
const SVG_PARTS: Record<string, unknown> = { path: Path, circle: Circle, rect: Rect, line: Line, polyline: Polyline, polygon: Polygon, g: G, ellipse: Ellipse };
function Icon({ n }: { n: Extract<SNode, { t: 'el' }> }) {
  const scope = useScope();
  const m = matchCss('svg', classes(n), scope.chain);
  if (m.hide || n.a?.['aria-hidden'] === 'false') return null;
  const ink = (typeof scope.text.color === 'string' ? scope.text.color : color.ink) as string;
  const a = n.a ?? {};
  const w = typeof m.v.width === 'number' ? m.v.width : Number(a.width) || 20;
  const h = typeof m.v.height === 'number' ? m.v.height : Number(a.height) || w;
  const paint = (x: unknown) => (x === 'currentColor' ? ink : typeof x === 'string' ? x : undefined);
  const draw = (k: SNode, i: number): ReactNode => {
    if (k.t !== 'el') return null;
    const P = SVG_PARTS[k.tag] as ((p: Record<string, unknown>) => ReactNode) | undefined;
    if (!P) return null;
    const { className: _c, ...rest } = (k.a ?? {}) as Record<string, unknown>;
    const props: Record<string, unknown> = { ...rest, key: i };
    if ('fill' in rest) props.fill = paint(rest.fill); if ('stroke' in rest) props.stroke = paint(rest.stroke);
    return <P {...props}>{k.kids.map(draw)}</P>;
  };
  return (
    <Svg width={w} height={h} viewBox={typeof a.viewBox === 'string' ? a.viewBox : `0 0 ${w} ${h}`} fill={paint(a.fill ?? 'none')} stroke={paint(a.stroke)} strokeWidth={a.strokeWidth as number | undefined}
      strokeLinecap={a.strokeLinecap as 'round' | undefined} strokeLinejoin={a.strokeLinejoin as 'round' | undefined} style={[m.v as ViewStyle, { width: w, height: h }]}>
      {n.kids.map(draw)}
    </Svg>
  );
}

/** A CSS grid of N columns: each child gets an equal share of the row, less the gaps (measured, as percentages and gaps do not add up in React Native). */
function Grid({ cols, style, kids }: { cols: number; style: unknown; kids: SNode[] }) {
  const [w, setW] = useState(0);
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

/** A strip of wide cards swiped sideways, one at a time (the site's scroll-snap grids: the week of shifts, promotions). */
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
      {kids.filter((k) => k.t !== 'text' || k.v.trim()).map((k, i) => <View key={i} ref={mark(k, i)} collapsable={false} style={{ width: cell || 280 }}><Nodes nodes={[k]} /></View>)}
    </ScrollView>
  );
}

/** A grid with sized columns ("2.6rem 1fr", "auto 1fr"): rows of cells, a length is that wide, auto is its content's
 *  width, fr shares what is left. */
function TrackGrid({ tracks, style, kids }: { tracks: Array<number | 'fr' | 'auto'>; style: unknown; kids: SNode[] }) {
  const flat = StyleSheet.flatten(style as ViewStyle) ?? {};
  const gap = typeof flat.columnGap === 'number' ? flat.columnGap : 0;
  const rowGap = typeof flat.rowGap === 'number' ? flat.rowGap : 0;
  const items = kids.filter((k) => k.t !== 'text' || k.v.trim());
  const rows: SNode[][] = [];
  for (let i = 0; i < items.length; i += tracks.length) rows.push(items.slice(i, i + tracks.length));
  return (
    <View style={[style as ViewStyle, { flexDirection: 'column', flexWrap: 'nowrap', alignItems: 'stretch', rowGap }]}>
      {rows.map((r, i) => (
        <View key={i} style={{ flexDirection: 'row', alignSelf: 'stretch', columnGap: gap, alignItems: (flat.alignItems as ViewStyle['alignItems']) ?? 'stretch' }}>
          {r.map((k, j) => { const t = tracks[j]; return <View key={j} style={typeof t === 'number' ? { width: t, flexShrink: 0 } : t === 'auto' ? { flexShrink: 0, maxWidth: '60%' } : { flex: 1, minWidth: 0 }}><Nodes nodes={[k]} /></View>; })}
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

function Chips({ n }: { n: SNode }) {
  const ctx = useScreen();
  const items: Array<{ label: string; href: string; on: boolean }> = [];
  const visit = (k: SNode) => {
    if (k.t === 'c' && typeof k.p.href === 'string') items.push({ label: textOf(k.kids), href: k.p.href, on: k.p['aria-current'] === 'page' || k.p['aria-current'] === true });
    else if (k.t === 'el' && k.tag === 'a' && typeof k.a?.href === 'string') items.push({ label: textOf(k.kids), href: k.a.href, on: k.a['aria-current'] === 'page' });
    else if (k.t !== 'text') k.kids?.forEach(visit);
  };
  n.t === 'el' && n.kids.forEach(visit);
  if (!items.length) return null;
  return (
    <FadeRow contentContainerStyle={{ gap: space.sm, paddingVertical: space.xs }} style={{ marginBottom: space.md, flexGrow: 0 }}
      accessibilityLabel={typeof n.t === 'string' && n.t === 'el' ? String(n.a?.['aria-label'] ?? '') : undefined}>
      {items.map((i) => <FocusChip key={i.href + i.label} on={i.on}><Chip label={i.label} on={i.on} onPress={() => ctx.open(i.href)} /></FocusChip>)}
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
  if (!classes(n).includes('adm-table--cards') && !labelled) return (
    <ScrollView horizontal style={{ marginBottom: space.md }} contentContainerStyle={{ flexDirection: 'column' }}>
      {head.length ? <View style={[s.tRow, { borderBottomWidth: 1.5, borderBottomColor: color.ink }]}>{head.map((h, j) => <View key={j} style={s.tCell}><Text style={[type.small, { fontFamily: font.semi, color: color.ink }]}>{h}</Text></View>)}</View> : null}
      {rows.map((cs, i) => (
        <View key={i} style={s.tRow}>
          {cs.map((cell, j) => <View key={j} style={s.tCell}><Nodes nodes={cell.t === 'el' ? cell.kids : []} /></View>)}
        </View>
      ))}
    </ScrollView>
  );
  return (
    <View style={{ marginBottom: space.md }}>
      {(cut ? rows.slice(0, fold) : rows).map((cs, i) => <RowCard key={i} cs={cs} head={head} />)}
      {cut ? <Button label={`Show all ${rows.length}`} variant="ghost" size="sm" onPress={() => setAll(true)} testID="table-show-all" /> : null}
    </View>
  );
}
/** One row of a card table: its title and first details, the rest behind "All details" (REQ-998 design pass: a car was a
 *  ten-line table on the phone). */
const ROW_SHOWN = 4;
const firstHref = (nodes: SNode[]): string | null => {
  for (const k of nodes) {
    if (k.t === 'el') { if (k.tag === 'a' && typeof k.a?.href === 'string') return k.a.href; const h = firstHref(k.kids); if (h) return h; }
    else if (k.t === 'c' && k.kids) { const h = firstHref(k.kids); if (h) return h; }
  }
  return null;
};
/** REQ-1253 (Abbas, Dec 16: "the admin car tab and bookings tab look like shit"): a row of a table is an iOS list card: its
 *  title in 17 pt semibold with a chevron when it opens something (the whole card opens it), then its details as quiet
 *  label and value lines under hairlines, the rest behind "All details". */
function RowCard({ cs, head }: { cs: SNode[]; head: string[] }) {
  const ctx = useScreen();
  const [all, setAll] = useState(false);
  const filled = cs.map((cell, j) => ({ cell, j })).filter(({ cell }) => { const kids = cell.t === 'el' ? cell.kids : []; return kids.length && (textOf(kids) || kids.some((x) => x.t === 'c' || (x.t === 'el' && x.tag !== 'span'))); });
  const shown = all ? filled : filled.slice(0, ROW_SHOWN);
  const more = filled.length - shown.length;
  const first = cs[0]?.t === 'el' ? cs[0].kids : [];
  const href = firstHref(first);
  const title = textOf(first);
  const body = (
    <>
      {shown.map(({ cell, j }, i) => {
        const kids = cell.t === 'el' ? cell.kids : [];
        if (j === 0) return (
          <View key={j} style={s.rowHead}>
            <View style={{ flex: 1 }}>{href && title ? <Text style={s.rowTitle} numberOfLines={2}>{title}</Text> : <Nodes nodes={kids} text={s.rowTitle} />}</View>
            {href ? <KitIcon name="next" size={18} tint={color.groupedMark} /> : null}
          </View>);
        const label = head[j] ?? '';
        // a long value (a task's whole text) reads from the left under its label, not as a ragged right column
        if (label && textOf(kids).length > 90) return <View key={j} style={[s.rowLine, { rowGap: 4 }]}><Text style={type.small}>{label}</Text><Nodes nodes={kids} /></View>;
        return (
          <View key={j} style={[s.cell, s.rowLine]}>
            {label ? <Text style={[type.small, s.cellLabel]}>{label}</Text> : null}
            <View style={{ flex: 1, alignItems: label ? 'flex-end' : 'flex-start' }}><Nodes nodes={kids} text={label ? { textAlign: 'right', color: color.ink } : undefined} /></View>
          </View>
        );
      })}
      {more > 0 || all ? <Pressable accessibilityRole="button" accessibilityState={{ expanded: all }} onPress={() => setAll(!all)} hitSlop={6} style={s.rowMore}>
        <Text style={[type.small, { color: color.red, fontFamily: font.semi }]}>{all ? 'Fewer details' : `All details (${more} more)`}</Text>
      </Pressable> : null}
    </>
  );
  if (!href) return <View style={s.rowCard}>{body}</View>;
  // the card opens its page; the "All details" and links inside keep their own taps
  return <Pressable accessibilityRole="link" accessibilityLabel={title || undefined} onPress={() => ctx.open(href)} style={({ pressed }) => [s.rowCard, pressed && { backgroundColor: color.field }]}>{body}</Pressable>;
}

function Kv({ n }: { n: SNode }) {
  const pairs: Array<[SNode[], SNode[]]> = [];
  let k: SNode[] | null = null;
  const visit = (x: SNode) => {
    if (x.t !== 'el') return;
    if (x.tag === 'dt') k = x.kids;
    else if (x.tag === 'dd') { pairs.push([k ?? [], x.kids]); k = null; }
    else x.kids.forEach(visit);
  };
  if (n.t === 'el') n.kids.forEach(visit);
  return (
    <View style={{ marginBottom: space.md }}>
      {pairs.map(([dt, dd], i) => (
        <View key={i} style={s.cell}>
          <Text style={[type.body, { color: color.muted, flexShrink: 1 }]}><Nodes nodes={dt} /></Text>
          <View style={{ flex: 1, alignItems: 'flex-end' }}><Nodes nodes={dd} text={{ textAlign: 'right', fontFamily: font.medium, color: color.ink }} /></View>
        </View>
      ))}
    </View>
  );
}

function List({ n, ordered }: { n: SNode; ordered: boolean }) {
  const items = n.t === 'el' ? n.kids.filter((k) => k.t !== 'text') : [];
  // the site's core.css: `ul[class], ol[class] { list-style: none }`, so a list with any class has no markers (REQ-1039:
  // the staff welcome's numbered cards read "1. 1. Welcome"); only the guide article lists (gd-ul, gd-stepblock) keep them
  const cs = classes(n);
  const plain = cs.length > 0 && !cs.some((c) => /^gd-/.test(c));
  return (
    <View style={{ marginBottom: space.md, gap: space.xs }}>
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
  const [open, setOpen] = useState(n.t === 'el' && !!n.a?.open);
  const kids = n.t === 'el' ? n.kids : [];
  const summary = kids.find((k) => k.t === 'el' && k.tag === 'summary');
  const rest = kids.filter((k) => k !== summary);
  return (
    <View style={[s.details, boxStyle(classes(n))]}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={s.summary}>
        <Text style={[type.h3, { flex: 1 }]}>{textOf(summary?.t === 'el' ? summary.kids : [])}</Text>
        <Text style={type.h3}>{open ? '−' : '+'}</Text>
      </Pressable>
      {open ? <Nodes nodes={rest} /> : null}
    </View>
  );
}

function Img({ n }: { n: SNode }) {
  const ctx = useScreen();
  const a = n.t === 'el' ? n.a ?? {} : {};
  const src = typeof a.src === 'string' ? a.src : '';
  if (!src) return null;
  const w = Number(a.width) || 0; const h = Number(a.height) || 0;
  const uri = /^https?:\/\//.test(src) ? src : `${siteOf(ctx)}${src}`;
  // a mark or an icon (the site gives it a small width): its own size, no frame
  if (w && w <= 160) return <Image source={{ uri }} accessibilityLabel={String(a.alt ?? '')} contentFit="contain" style={{ width: w, height: h || w, marginRight: 6 }} />;
  return <Image source={{ uri }} accessibilityLabel={String(a.alt ?? '')} contentFit="cover" style={{ width: '100%', aspectRatio: w && h ? w / h : 16 / 10, borderRadius: radius.md, marginBottom: space.md, backgroundColor: color.field }} />;
}
let SITE = 'https://carmacars.ca';
/** The site's address for pictures with a path only (set once from the app's config). */
export function setSite(url: string | undefined | null) { if (url) SITE = url.replace(/\/$/, ''); }
const siteOf = (_: ScreenCtx) => SITE;

/** A link drawn as a block: a button when the kit says so, otherwise a pressable box (a tile, a card). */
function LinkBlock({ href, kids, cls, css }: { href: string; kids: SNode[]; cls: string[]; css?: unknown }) {
  const ctx = useScreen();
  if (cls.some((c) => c === 'btn' || c.startsWith('btn--'))) return <ScreenButton label={textOf(kids)} cls={cls} onPress={() => ctx.open(href)} style={s.smallBtn} />;
  return <Pressable accessibilityRole="link" onPress={() => ctx.open(href)} style={({ pressed }) => [s.loneLink, ...(css ? [css as ViewStyle] : boxStyle(cls)), pressed && { opacity: 0.7 }]}><Nodes nodes={kids} /></Pressable>;
}
export const variantOf = (cls: string[]): 'primary' | 'dark' | 'outline' | 'ghost' | 'danger' =>
  cls.includes('btn--primary') || cls.includes('btn--red') ? 'primary' : cls.includes('btn--dark') || cls.includes('btn--black') ? 'dark' : cls.includes('btn--danger') ? 'danger' : cls.includes('btn--link') ? 'ghost' : 'outline';
/** The kit's small buttons sit in a row and keep their width. */
export const smallBtnStyle: ViewStyle = { minHeight: TOUCH, alignSelf: 'flex-start', marginBottom: 0 };

// ---------------------------------------------------------------- GET forms (search, filters, date ranges)
type FormState = { values: Record<string, string>; set: (k: string, v: string) => void; submit: () => void } | null;
const FormCtx = createContext<FormState>(null);

function GetForm({ n }: { n: SNode }) {
  const ctx = useScreen();
  const init = useMemo(() => formStart(n), [n]);
  const [values, setValues] = useState(init);
  const a = n.t === 'el' ? n.a ?? {} : {};
  const method = String(a.method ?? 'get').toLowerCase();
  const action = typeof a.action === 'string' ? a.action : ctx.path.split('?')[0]!;
  const submit = () => {
    const q = formQuery(values);
    ctx.open(q ? `${action}?${q}` : action);
  };
  if (method !== 'get') return <View style={boxStyle(classes(n))}><Nodes nodes={n.t === 'el' ? n.kids : []} /></View>;
  const set = (k: string, v: string) => setValues((o) => ({ ...o, [k]: v }));
  // the Admin slices' fields (DateInput, QuickRange) give their values to the same form
  return <FormCtx.Provider value={{ values, set, submit }}><AreaForm.Provider value={{ set, submit }}><View style={[s.form, ...boxStyle(classes(n))]}><Nodes nodes={n.t === 'el' ? n.kids : []} /></View></AreaForm.Provider></FormCtx.Provider>;
}
/** A form field's value and change, inside a GET form; null outside one. */
export const useFormField = (name: string | undefined): { value: string; set: (v: string) => void; submit: () => void } | null => {
  const f = useContext(FormCtx);
  if (!f || !name) return null;
  return { value: f.values[name] ?? '', set: (v) => f.set(name, v), submit: f.submit };
};

/** The row fades out in the colour it stands on (a white fade cut the buttons on the To do's black panel). */
function ActRow({ children }: { children: ReactNode }) {
  const black = useOnDark() === 'black';
  return <FadeRow style={[s.actRow, black ? { marginBottom: 0 } : null]} contentContainerStyle={s.actRowIn} {...(black ? { tint: color.black } : {})}>{children}</FadeRow>;
}

/** A box or a round choice inside its <label>: one control with its words, pressed anywhere on it, as on the site. */
function Tick({ input, label }: { input: SNode; label: string }) {
  const a = input.t === 'el' ? input.a ?? {} : {};
  const value = String(a.value ?? 'on');
  const f = useFormField(typeof a.name !== 'string' ? undefined : a.type === 'radio' ? a.name : tickKey(a.name, a.value));
  if (a.type === 'radio') return <Chip label={label} on={f?.value === value} onPress={() => f?.set(value)} />;
  return <Check label={label} on={!!f?.value} onChange={(on) => f?.set(on ? value : '')} />;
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
    return <Wrap style={{ marginBottom: space.md }}>{opts.map(([v, l]) => <Chip key={v} label={l} on={cur === v} onPress={() => { f?.set(v); }} />)}</Wrap>;
  }
  if (kind === 'checkbox') return <Check label={label} on={!!f?.value} onChange={(on) => f?.set(on ? String(a.value ?? 'on') : '')} />;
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
function HostButton({ n, m, inRow, even }: { n: SNode; m?: Match | null; inRow?: boolean; even?: boolean }) {
  const ctx = useScreen();
  const f = useContext(FormCtx);
  const cls = classes(n);
  const label = textOf(n.t === 'el' ? n.kids : []);
  const href = n.t === 'el' ? n.a?.href : undefined;
  // the kit's button, in the colours and size the site's CSS gives it in this place (a ghost button on a dark card is white)
  const v = m?.v ?? {}; const t = m?.t ?? {};
  const look: ViewStyle = { ...(v.backgroundColor ? { backgroundColor: v.backgroundColor } : {}), ...(v.borderColor ? { borderColor: v.borderColor, borderWidth: typeof v.borderWidth === 'number' ? v.borderWidth : 1.5 } : {}) };
  // in a row of buttons the words get the room (three of the site's buttons fit one line at 375 px, as on the site)
  const style = [cls.includes('btn--sm') ? s.smallBtn : null, look, inRow ? s.shrink : null, inRow ? { paddingHorizontal: space.md } : null, even ? s.even : null, inRow && !even ? { alignSelf: 'flex-start' as const } : null];
  const textStyle: TextStyle = { ...(t.color ? { color: t.color } : {}), ...(typeof t.fontSize === 'number' ? { fontSize: t.fontSize } : {}) };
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
  // draws the page again with that width's rules
  const { width } = useWindowDimensions();
  setCssWidth(width);
  const w = cssWidthFor(width);
  // room at the bottom for the floating Phone button and call chips (overlay.tsx)
  const room = useContext(FloatRoom);
  return <ScreenProvider ctx={ctx} key={w}>{page ? <View style={{ flexGrow: 1, backgroundColor: bg, paddingBottom: room }}><Nodes nodes={nodes} /></View> : <Nodes nodes={nodes} />}</ScreenProvider>;
}
export { Notice };

const s = StyleSheet.create({
  anchorMark: { position: 'absolute', top: 0, left: 0, width: 0, height: 0 },
  loneLink: { minHeight: 44, justifyContent: 'center' },
  linkRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 16 },
  shrink: { flexShrink: 1, minWidth: 0 },
  even: { flexGrow: 1, flexBasis: 0, minWidth: 0 },
  gridCell: { flexGrow: 1 },
  // links read as the app's tint colour, as iOS draws them (no web underline)
  link: { color: color.red },
  head: { marginBottom: space.sm },
  p: { marginBottom: space.sm },
  actRow: { flexGrow: 0, marginBottom: space.md },
  actRowIn: { gap: space.sm, alignItems: 'center' },
  headBox: { marginBottom: space.lg, gap: space.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' },
  card: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line, backgroundColor: color.white, padding: space.lg, marginBottom: space.md, shadowColor: color.black, shadowOpacity: 0.1, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  cardHead: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: space.sm, marginBottom: space.sm },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.md },
  tile: { flexGrow: 1, flexBasis: '45%', borderRadius: radius.md, borderWidth: 1, borderColor: color.line, padding: space.md, backgroundColor: color.white, gap: 2 },
  note: { borderRadius: radius.md, padding: space.md, backgroundColor: color.field, marginBottom: space.md },
  empty: { padding: space.lg, alignItems: 'center' },
  emptyRow: { flexDirection: 'row', gap: space.md },
  emptyMark: { width: 28, height: 28, borderRadius: 14, backgroundColor: color.track, alignItems: 'center', justifyContent: 'center' },
  hr: { height: StyleSheet.hairlineWidth, backgroundColor: color.line, marginVertical: space.md },
  rowCard: { borderRadius: 12, paddingHorizontal: space.lg, paddingVertical: space.md, marginBottom: space.sm, backgroundColor: color.white },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 28, marginBottom: 2 },
  rowTitle: { fontFamily: font.semi, fontSize: 17, lineHeight: 22, color: color.ink },
  rowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E5E5EA', paddingVertical: 8 },
  rowMore: { minHeight: 36, justifyContent: 'center', marginTop: 2 },
  tRow: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  tCell: { width: 150, paddingVertical: space.sm, paddingRight: space.md },
  cell: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md, paddingVertical: 4, alignItems: 'flex-start' },
  cellLabel: { flexShrink: 0, maxWidth: '45%' },
  details: { borderRadius: radius.md, borderWidth: 1, borderColor: color.line, paddingHorizontal: space.md, marginBottom: space.md },
  summary: { minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  form: { gap: space.sm, marginBottom: space.md },
  input: { minHeight: TOUCH, borderRadius: radius.sm, fontFamily: font.text, borderWidth: 1.5, borderColor: color.line, backgroundColor: color.field, paddingHorizontal: space.md, fontSize: 16, color: color.ink, marginBottom: space.sm },
  smallBtn: { minHeight: btn.height.sm, alignSelf: 'flex-start', marginBottom: 0 },
  missing: { borderRadius: radius.md, borderWidth: 1, borderStyle: 'dashed', borderColor: color.line, padding: space.md, marginBottom: space.md, gap: space.xs }
});

/** A pill of a sideways row that reports itself to the row when it is the chosen one (fade-row.tsx scrolls it into view). */
function FocusChip({ on, children }: { on: boolean; children: React.ReactNode }) {
  const focus = useFadeFocus();
  return <View onLayout={on && focus ? (e) => focus(e.nativeEvent.layout.x, e.nativeEvent.layout.width) : undefined}>{children}</View>;
}
