import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextStyle, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import type { SNode } from '../../shared.ts';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { Badge, Button, Check, Chip, Notice, Small, Wrap } from '@/ui/kit';
import { classes, clientFor, textOf, type ScreenCtx } from './registry';
import { SLICE2_CLIENTS } from '@/ui/clients';
import { FormCtx as AreaForm, ScreenCtx as AreaScreen } from '@/ui/clients/common/parts';
import { SLICE5_CLIENTS } from '@/ui/clients/slice5';
import { SLICE3_CLIENTS } from '@/ui/clients/slice3';
import type { ClientComp } from '@/ui/clients/types';

/** Counterparts kept by area (src/ui/clients, the Admin slices), next to the ones registered here. */
const AREA_CLIENTS: Record<string, ClientComp> = { ...SLICE2_CLIENTS, ...SLICE3_CLIENTS, ...SLICE5_CLIENTS };

// REQ-842: draws a portal page of the website from its own tree (ScreenDoc nodes). HTML elements are drawn by their tag
// and the design kit's classes (the same names as web/src/styles: ad-head, pt-card, ad-tiles, ad-kv, ad-filters, ad-b,
// btn); tables become one card per row with each column's label; GET forms (search, filters) open the page with their
// fields as the query. Client components are drawn by their registered counterparts (registry.ts). Layout only adapts
// to the phone: every word, label, link and button of the page is drawn.

const Ctx = createContext<ScreenCtx | null>(null);
export const useScreen = (): ScreenCtx => { const c = useContext(Ctx); if (!c) throw new Error('ScreenProvider is missing'); return c; };
export function ScreenProvider({ ctx, children }: { ctx: ScreenCtx; children: ReactNode }) { return <Ctx.Provider value={ctx}>{children}</Ctx.Provider>; }

const INLINE = new Set(['span', 'strong', 'b', 'em', 'i', 'small', 'code', 'time', 'abbr', 'a', 'label', 'sup', 'sub', 'br', 'mark', 's', 'u', 'kbd', 'data', 'q', 'cite', 'bdi', 'wbr']);
const SKIP = new Set(['svg', 'script', 'style', 'template', 'iframe', 'canvas', 'video', 'audio', 'source', 'option', 'datalist', 'colgroup', 'col']);
const hidden = (n: SNode) => { const c = classes(n); return c.includes('vh') || c.includes('sr-only') || c.includes('visually-hidden') || c.includes('print-only'); };

/** True when a node is drawn inside a line of text. */
export function isInline(n: SNode): boolean {
  if (n.t === 'text') return true;
  if (n.t === 'el') return INLINE.has(n.tag) && !isButton(n) && !n.kids.some((k) => !isInline(k));
  const c = clientFor(n.c);
  return !!c?.inline?.(n.p, n.kids);
}
const isButton = (n: SNode) => classes(n).some((c) => c === 'btn' || c.startsWith('btn--'));

/** Several nodes: runs of inline nodes become one paragraph; blocks are drawn in turn. */
export function Nodes({ nodes, text }: { nodes: SNode[] | undefined; text?: TextStyle }) {
  const out: ReactNode[] = [];
  let run: SNode[] = [];
  const flush = () => {
    if (run.some((n) => n.t !== 'text' || n.v.trim())) out.push(<Text key={`t${out.length}`} style={[type.body, text]}>{run.map((n, i) => <Inline key={i} n={n} />)}</Text>);
    run = [];
  };
  for (const n of nodes ?? []) {
    if (n.t !== 'text' && (hidden(n) || (n.t === 'el' && SKIP.has(n.tag)))) continue;
    if (isInline(n)) run.push(n);
    else { flush(); out.push(<Block key={`b${out.length}`} n={n} />); }
  }
  flush();
  return <>{out}</>;
}

function Inline({ n }: { n: SNode }) {
  const ctx = useScreen();
  if (n.t === 'text') return <>{n.v}</>;
  if (n.t === 'c') { const C = clientFor(n.c)!; return <C p={n.p} kids={n.kids} ctx={ctx} />; }
  if (n.tag === 'br') return <>{'\n'}</>;
  const st = inlineStyle(n);
  if (n.tag === 'a' && typeof n.a?.href === 'string') {
    const href = n.a.href;
    return <Text accessibilityRole="link" style={[st, s.link]} onPress={() => ctx.open(href)}>{n.kids.map((k, i) => <Inline key={i} n={k} />)}</Text>;
  }
  return <Text style={st}>{n.kids.map((k, i) => <Inline key={i} n={k} />)}</Text>;
}

function inlineStyle(n: SNode): TextStyle {
  const c = classes(n);
  const st: { -readonly [K in keyof TextStyle]: TextStyle[K] } = {};
  if (n.t === 'el' && (n.tag === 'strong' || n.tag === 'b')) st.fontFamily = font.semi;
  if (n.t === 'el' && (n.tag === 'em' || n.tag === 'i')) st.fontStyle = 'italic';
  if (n.t === 'el' && (n.tag === 'small' || c.includes('small'))) Object.assign(st, { fontSize: type.small.fontSize });
  if (n.t === 'el' && n.tag === 'code') st.fontFamily = 'Courier';
  if (c.includes('muted')) st.color = color.muted;
  if (c.includes('ad-late') || c.includes('error') || c.includes('is-bad')) st.color = color.red;
  if (c.includes('ad-b')) return { ...st, fontFamily: font.semi };
  return st;
}

/** One block element. */
function Block({ n }: { n: SNode }) {
  const ctx = useScreen();
  if (n.t === 'text') return null;
  if (n.t === 'c') {
    const C = clientFor(n.c);
    if (C) return <C p={n.p} kids={n.kids} ctx={ctx} />;
    // the area maps of the Admin slices (src/ui/clients): children arrive already drawn
    const A = AREA_CLIENTS[n.c];
    if (A) return <AreaScreen.Provider value={ctx}><AreaPart A={A} p={drawProps(n.p) as Record<string, unknown>} kids={n.kids?.length ? <Nodes nodes={n.kids} /> : undefined} ctx={ctx} /></AreaScreen.Provider>;
    return <Missing id={n.c} kids={n.kids} />;
  }
  const c = classes(n);
  const tag = n.tag;
  if (isButton(n)) return <HostButton n={n} />;
  if (c.includes('ad-b')) return <Badge label={textOf(n.kids)} tone={c.includes('ad-b--red') ? 'red' : c.includes('ad-b--light') || c.includes('ad-b--grey') || c.includes('ad-b--wait') ? 'muted' : 'dark'} />;
  if (c.includes('ad-filters') || c.includes('ad-tabs') || c.includes('lf__chips') || c.includes('pt-tabs')) return <Chips n={n} />;
  if (tag === 'table') return <TableCards n={n} />;
  if (tag === 'dl') return <Kv n={n} />;
  if (tag === 'ul' || tag === 'ol') return <List n={n} ordered={tag === 'ol'} />;
  if (tag === 'details') return <Details n={n} />;
  if (tag === 'img') return <Img n={n} />;
  if (tag === 'hr') return <View style={s.hr} />;
  if (tag === 'form') return <GetForm n={n} />;
  if (tag === 'input' || tag === 'select' || tag === 'textarea') return <Input n={n} />;
  if (/^h[1-6]$/.test(tag)) {
    const lvl = c.includes('d1') || c.includes('d2') ? 1 : c.includes('d3') ? 1 : c.includes('d4') ? 3 : Number(tag[1]);
    return <Text accessibilityRole="header" style={[lvl <= 1 ? type.h1 : lvl === 2 ? type.h2 : type.h3, s.head]}><Nodes nodes={n.kids} /></Text>;
  }
  if (tag === 'p' || tag === 'figcaption' || tag === 'blockquote' || tag === 'address' || tag === 'pre' || tag === 'caption') {
    const tx: TextStyle = { ...(c.includes('small') ? type.small : type.body), ...(c.includes('muted') ? { color: color.muted } : {}), ...(c.includes('pt-kicker') ? type.eyebrow : {}), ...(c.includes('lead') ? type.lead : {}) };
    if (c.includes('ad-empty')) return <View style={s.empty}><Text style={[type.body, { color: color.muted, textAlign: 'center' }]}><Nodes nodes={n.kids} /></Text></View>;
    return <View style={s.p}><Nodes nodes={n.kids} text={tx} /></View>;
  }
  if (tag === 'a') return <LinkBlock href={String(n.a?.href ?? '')} kids={n.kids} cls={c} />;
  return <View style={boxStyle(c)}><Nodes nodes={n.kids} text={c.includes('muted') ? { color: color.muted } : c.includes('small') ? type.small : undefined} /></View>;
}

/** The kit's boxes by class (web/src/styles: admin.css, portal.css). */
function boxStyle(c: string[]): ViewStyle[] {
  const st: ViewStyle[] = [];
  if (c.includes('ad-head')) st.push(s.headBox);
  if (c.includes('ad-head__actions') || c.includes('ad-actions') || c.includes('pt-actions') || c.includes('row') || c.includes('btn-row')) st.push(s.actions);
  if (c.includes('pt-card') || c.includes('ad-card') || c.includes('card')) st.push(s.card);
  if (c.includes('ad-card--warn')) st.push({ borderColor: color.warnLine, backgroundColor: color.warnSoft });
  if (c.includes('pt-card--next')) st.push({ borderColor: color.ink, borderWidth: 1.5 });
  if (c.includes('pt-card__head')) st.push(s.cardHead);
  if (c.includes('ad-tiles')) st.push(s.tiles);
  if (c.includes('ad-tile')) st.push(s.tile);
  if (c.includes('is-warn')) st.push({ borderColor: color.red });
  if (c.includes('notice') || c.includes('pt-note') || c.includes('ad-note') || c.includes('callout')) st.push(s.note);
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
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingVertical: space.xs }} style={{ marginBottom: space.md, flexGrow: 0 }}
      accessibilityLabel={typeof n.t === 'string' && n.t === 'el' ? String(n.a?.['aria-label'] ?? '') : undefined}>
      {items.map((i) => <Chip key={i.href + i.label} label={i.label} on={i.on} onPress={() => ctx.open(i.href)} />)}
    </ScrollView>
  );
}

/** Rows of a table as cards: the first cell is the card's title, every other cell is its column's label and value. */
function TableCards({ n }: { n: SNode }) {
  const rows: SNode[][] = []; let head: string[] = [];
  const cells = (tr: SNode) => (tr.t === 'el' ? tr.kids.filter((k) => k.t === 'el' && (k.tag === 'td' || k.tag === 'th')) : []);
  const walkRows = (k: SNode, inHead: boolean) => {
    if (k.t !== 'el') return;
    if (k.tag === 'tr') { const cs = cells(k); if (inHead || cs.every((x) => x.t === 'el' && x.tag === 'th')) { if (!head.length) head = cs.map((x) => textOf(x.t === 'el' ? x.kids : [])); } else rows.push(cs); return; }
    if (k.tag === 'caption') return;
    k.kids.forEach((x) => walkRows(x, inHead || k.tag === 'thead'));
  };
  if (n.t === 'el') n.kids.forEach((k) => walkRows(k, false));
  if (!rows.length) return null;
  return (
    <View style={{ marginBottom: space.md }}>
      {rows.map((cs, i) => (
        <View key={i} style={s.rowCard}>
          {cs.map((cell, j) => {
            const kids = cell.t === 'el' ? cell.kids : [];
            if (!kids.length || (!textOf(kids) && !kids.some((x) => x.t === 'c' || (x.t === 'el' && x.tag !== 'span')))) return null;
            if (j === 0) return <View key={j} style={{ marginBottom: space.sm }}><Nodes nodes={kids} text={{ fontFamily: font.semi, color: color.ink }} /></View>;
            const label = head[j] ?? '';
            return (
              <View key={j} style={s.cell}>
                {label ? <Text style={[type.small, s.cellLabel]}>{label}</Text> : null}
                <View style={{ flex: 1, alignItems: label ? 'flex-end' : 'flex-start' }}><Nodes nodes={kids} text={label ? { textAlign: 'right' } : undefined} /></View>
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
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
  const plain = classes(n).some((c) => /list--plain|ad-list|pt-list|unstyled|links/.test(c));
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
  return <Image source={{ uri }} accessibilityLabel={String(a.alt ?? '')} contentFit="cover" style={{ width: '100%', aspectRatio: w && h ? w / h : 16 / 10, borderRadius: radius.md, marginBottom: space.md, backgroundColor: color.field }} />;
}
let SITE = 'https://carmacars.ca';
/** The site's address for pictures with a path only (set once from the app's config). */
export function setSite(url: string | undefined | null) { if (url) SITE = url.replace(/\/$/, ''); }
const siteOf = (_: ScreenCtx) => SITE;

/** A link drawn as a block: a button when the kit says so, otherwise a pressable box (a tile, a card). */
function LinkBlock({ href, kids, cls }: { href: string; kids: SNode[]; cls: string[] }) {
  const ctx = useScreen();
  if (cls.some((c) => c === 'btn' || c.startsWith('btn--'))) return <Button label={textOf(kids)} variant={variantOf(cls)} onPress={() => ctx.open(href)} style={cls.includes('btn--sm') ? s.smallBtn : undefined} />;
  return <Pressable accessibilityRole="link" onPress={() => ctx.open(href)} style={({ pressed }) => [...boxStyle(cls), pressed && { opacity: 0.7 }]}><Nodes nodes={kids} /></Pressable>;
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
  const init = useMemo(() => { const v: Record<string, string> = {}; const visit = (k: SNode) => { if (k.t !== 'el') return; const nm = k.a?.name; if (typeof nm === 'string' && (k.tag === 'input' || k.tag === 'select' || k.tag === 'textarea')) { if (k.a?.type === 'checkbox' || k.a?.type === 'radio') { if (k.a?.checked) v[nm] = String(k.a?.value ?? 'on'); } else v[nm] = String(k.a?.value ?? (k.tag === 'select' ? firstOption(k) : '')); } k.kids.forEach(visit); }; visit(n); return v; }, [n]);
  const [values, setValues] = useState(init);
  const a = n.t === 'el' ? n.a ?? {} : {};
  const method = String(a.method ?? 'get').toLowerCase();
  const action = typeof a.action === 'string' ? a.action : ctx.path.split('?')[0]!;
  const submit = () => {
    const q = Object.entries(values).filter(([, v]) => v !== '').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
    ctx.open(q ? `${action}?${q}` : action);
  };
  if (method !== 'get') return <View style={boxStyle(classes(n))}><Nodes nodes={n.t === 'el' ? n.kids : []} /></View>;
  const set = (k: string, v: string) => setValues((o) => ({ ...o, [k]: v }));
  // the Admin slices' fields (DateInput, QuickRange) give their values to the same form
  return <FormCtx.Provider value={{ values, set, submit }}><AreaForm.Provider value={{ set, submit }}><View style={[s.form, ...boxStyle(classes(n))]}><Nodes nodes={n.t === 'el' ? n.kids : []} /></View></AreaForm.Provider></FormCtx.Provider>;
}
const firstOption = (sel: SNode): string => { let v = ''; const visit = (k: SNode) => { if (v || k.t !== 'el') return; if (k.tag === 'option') v = String(k.a?.value ?? textOf(k.kids)); else k.kids.forEach(visit); }; visit(sel); return v; };
/** A form field's value and change, inside a GET form; null outside one. */
export const useFormField = (name: string | undefined): { value: string; set: (v: string) => void; submit: () => void } | null => {
  const f = useContext(FormCtx);
  if (!f || !name) return null;
  return { value: f.values[name] ?? '', set: (v) => f.set(name, v), submit: f.submit };
};

function Input({ n }: { n: SNode }) {
  const a = n.t === 'el' ? n.a ?? {} : {};
  const name = typeof a.name === 'string' ? a.name : undefined;
  const f = useFormField(name);
  const kind = String(a.type ?? (n.t === 'el' ? n.tag : 'text'));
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
    <TextInput accessibilityLabel={label} placeholder={label} placeholderTextColor={color.muted} value={f?.value ?? String(a.value ?? '')} editable={!!f}
      onChangeText={(v) => f?.set(v)} onSubmitEditing={() => f?.submit()} returnKeyType={kind === 'search' ? 'search' : 'done'}
      keyboardType={kind === 'number' ? 'numeric' : kind === 'email' ? 'email-address' : kind === 'tel' ? 'phone-pad' : 'default'}
      autoCapitalize={kind === 'email' || kind === 'search' ? 'none' : 'sentences'} multiline={n.t === 'el' && n.tag === 'textarea'} style={s.input} />
  );
}

/** A host button: inside a GET form it sends the form; elsewhere it is the page's words only (its work runs on the site). */
function HostButton({ n }: { n: SNode }) {
  const ctx = useScreen();
  const f = useContext(FormCtx);
  const cls = classes(n);
  const label = textOf(n.t === 'el' ? n.kids : []);
  const href = n.t === 'el' ? n.a?.href : undefined;
  if (typeof href === 'string') return <Button label={label} variant={variantOf(cls)} onPress={() => ctx.open(href)} style={cls.includes('btn--sm') ? s.smallBtn : undefined} />;
  return <Button label={label} variant={variantOf(cls)} disabled={!f} onPress={() => f?.submit()} style={cls.includes('btn--sm') ? s.smallBtn : undefined} />;
}

/** A client component with no native counterpart yet: its inner content if it has any, and the site for the rest. */
function Missing({ id, kids }: { id: string; kids?: SNode[] }) {
  const ctx = useScreen();
  if (kids?.length) return <Nodes nodes={kids} />;
  return (
    <View style={s.missing} testID="screen-missing">
      <Small>{__DEV__ ? `No native part for ${id}.` : 'This part opens on carmacars.ca.'}</Small>
      <Button label="Open on carmacars.ca" variant="ghost" onPress={() => ctx.open(`web:${ctx.path}`)} style={s.smallBtn} />
    </View>
  );
}

/** An Admin slice counterpart (src/ui/clients), drawn as its own component so its hooks stay its own. */
function AreaPart({ A, ...props }: { A: ClientComp; p: Record<string, unknown>; kids?: ReactNode; ctx: ScreenCtx }) { return <>{A(props)}</>; }
/** Props the page passed as drawn elements arrive as { $nodes } (server/mobile/screen.ts): drawn here, at any depth. */
function drawProps(v: unknown, depth = 0): unknown {
  if (depth > 6 || !v || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map((x) => drawProps(x, depth + 1));
  const o = v as Record<string, unknown>;
  if (Array.isArray(o.$nodes)) return <Nodes nodes={o.$nodes as SNode[]} />;
  return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, drawProps(x, depth + 1)]));
}

/** The whole page. */
export function ScreenNodes({ nodes, ctx }: { nodes: SNode[]; ctx: ScreenCtx }) {
  return <ScreenProvider ctx={ctx}><Nodes nodes={nodes} /></ScreenProvider>;
}
export { Notice };

const s = StyleSheet.create({
  link: { color: color.red, textDecorationLine: 'underline' },
  head: { marginBottom: space.sm },
  p: { marginBottom: space.sm },
  headBox: { marginBottom: space.lg, gap: space.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' },
  card: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line, backgroundColor: color.white, padding: space.lg, marginBottom: space.md, shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  cardHead: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: space.sm, marginBottom: space.sm },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.md },
  tile: { flexGrow: 1, flexBasis: '45%', borderRadius: radius.md, borderWidth: 1, borderColor: color.line, padding: space.md, backgroundColor: color.white, gap: 2 },
  note: { borderRadius: radius.md, padding: space.md, backgroundColor: color.field, marginBottom: space.md },
  empty: { padding: space.lg, alignItems: 'center' },
  hr: { height: StyleSheet.hairlineWidth, backgroundColor: color.line, marginVertical: space.md },
  rowCard: { borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line, padding: space.md, marginBottom: space.sm, backgroundColor: color.white },
  cell: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md, paddingVertical: 4, alignItems: 'flex-start' },
  cellLabel: { flexShrink: 0, maxWidth: '45%' },
  details: { borderRadius: radius.md, borderWidth: 1, borderColor: color.line, paddingHorizontal: space.md, marginBottom: space.md },
  summary: { minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  form: { gap: space.sm, marginBottom: space.md },
  input: { minHeight: TOUCH, borderRadius: radius.sm, fontFamily: font.text, borderWidth: 1.5, borderColor: color.line, backgroundColor: color.field, paddingHorizontal: space.md, fontSize: 16, color: color.ink, marginBottom: space.sm },
  smallBtn: { minHeight: TOUCH, alignSelf: 'flex-start', marginBottom: 0 },
  missing: { borderRadius: radius.md, borderWidth: 1, borderStyle: 'dashed', borderColor: color.line, padding: space.md, marginBottom: space.md, gap: space.xs }
});
