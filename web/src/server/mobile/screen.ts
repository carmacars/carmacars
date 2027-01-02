import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '@/lib/env';
import { Fragment, Suspense, isValidElement, type ReactNode } from 'react';
import type { ScreenDoc, SNode } from '@/features/mobile-api/screen';
import { screenStyle } from '@/features/mobile-api/screen-style';
import { SECTIONS } from '@/app/admin/settings/sections';
import { createElement } from 'react';
import { SCREEN_LAYOUTS, SCREEN_PAGES } from './screen-pages';
import { withScreenPath } from './context';
import { movedPath } from '@/lib/moved-paths';

// REQ-842: a portal page of the website as a native screen, with no second copy of the page. The page's own server
// component runs here, as the app's signed-in person (the mobile call's token, src/server/mobile/context.ts), so it makes
// the same reads with the same checks as in a browser. Its element tree is then flattened into plain data:
//   - server components (plain or async functions) are called and their output walked;
//   - client components ('use client' modules) stay as one node with their name and their props, which React already
//     requires to be plain data; the app draws each with its native counterpart (apps/carmacars-native/src/ui/screen);
//   - HTML elements keep their tag, class, link, picture and test id, and their children.
// A redirect() or notFound() of the page becomes the answer's redirect or a not-found. Nothing here decides access.

const KEY = () => { const e = env(); return e.SUPABASE_JWT_SECRET || e.SUPABASE_SERVICE_ROLE_KEY || e.LOCAL_AUTH_SECRET || ''; };
function signBound(id: string, bound: unknown): string {
  return createHmac('sha256', KEY()).update(`screen-action\n${id}\n${JSON.stringify(bound)}`).digest('base64url');
}
/** The arguments a page bound to a server action, when the app sends them back with the signature the screen gave. */
export function boundArgs(a: { $action?: unknown; name?: unknown; bound?: unknown; sig?: unknown } | undefined, name: string): unknown[] | null {
  if (!KEY() || !a || typeof a.$action !== 'string' || a.name !== name || !Array.isArray(a.bound) || typeof a.sig !== 'string') return null;
  const bound = a.bound; const sig = a.sig;
  const want = Buffer.from(signBound(`${a.$action}#${name}`, bound)); const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got) ? bound : null;
}

const CLIENT_REF = Symbol.for('react.client.reference');
const SERVER_REF = Symbol.for('react.server.reference');
const LAZY = Symbol.for('react.lazy');
const MEMO = Symbol.for('react.memo');
const FORWARD = Symbol.for('react.forward_ref');
const PROVIDER = Symbol.for('react.context');
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '\u2019', lsquo: '\u2018', rdquo: '\u201d', ldquo: '\u201c', hellip: '\u2026', ndash: '\u2013', mdash: '\u2014', middot: '\u00b7', copy: '\u00a9', reg: '\u00ae', trade: '\u2122', times: '\u00d7' };
/** Server HTML (dangerouslySetInnerHTML) arrives as text: its character references become the characters they name. */
const entities = (s: string) => s.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (m, e: string) => {
  if (e[0] === '#') { const c = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : m; }
  return NAMED[e.toLowerCase()] ?? m;
});
const CONSUMER = Symbol.for('react.consumer');

const VOID = new Set(['br', 'hr', 'img', 'input', 'wbr', 'meta', 'link', 'source', 'col']);
const DROP_HTML = new Set(['script', 'style', 'svg', 'noscript', 'template', 'iframe']);
/** Server HTML (dangerouslySetInnerHTML: guide chapters, legal pages) as nodes, so headings, lists, tips and tables keep
 *  their shape in the app. The HTML is our own (markdown rendered on the server); a stray close tag is ignored. */
export function htmlNodes(html: string): SNode[] {
  const root: SNode & { t: 'el' } = { t: 'el', tag: 'root', kids: [] };
  const stack: Array<SNode & { t: 'el' }> = [root];
  let drop = 0;
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)((?:\s+[^\s=>\/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)|</g;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    if (m[0].startsWith('<!--')) continue;
    const top = stack[stack.length - 1]!;
    if (m[5] !== undefined || m[0] === '<') { if (!drop) { const v = entities(m[5] ?? '<'); if (v) top.kids.push({ t: 'text', v }); } continue; }
    const tag = m[2]!.toLowerCase();
    if (m[1]) { // a close tag: up to its element
      if (DROP_HTML.has(tag)) { drop = Math.max(0, drop - 1); continue; }
      const at = stack.map((x) => x.tag).lastIndexOf(tag);
      if (at > 0) stack.length = at;
      continue;
    }
    if (DROP_HTML.has(tag)) { if (!m[4]) drop++; continue; }
    if (drop) continue;
    const a: Record<string, string | number | boolean> = {};
    for (const am of (m[3] ?? '').matchAll(/([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
      const k = am[1]!.toLowerCase() === 'class' ? 'className' : am[1]!.toLowerCase() === 'colspan' ? 'colSpan' : am[1]!;
      if ((KEEP as readonly string[]).includes(k)) a[k] = entities(am[2] ?? am[3] ?? am[4] ?? 'true');
    }
    // a guide picture's pins and frames are placed by their style, in per cent of the picture
    if (/\bgd-(pin|hl)\b/.test(String(a.className ?? ''))) { const st = screenStyle(Object.fromEntries((/style\s*=\s*"([^"]*)"/.exec(m[3] ?? '')?.[1] ?? '').split(';').map((x) => x.split(':', 2) as [string, string]))); if (st) a.style = st; }
    const el: SNode & { t: 'el' } = { t: 'el', tag, kids: [], ...(Object.keys(a).length ? { a } : {}) };
    top.kids.push(el);
    if (!VOID.has(tag) && !m[4]) stack.push(el);
  }
  return root.kids;
}
/** HTML attributes the app reads; the rest (event handlers, aria noise) stays on the web. A style
 *  goes as the few plain values the app draws (screenStyle). */
const KEEP = ['className', 'href', 'src', 'alt', 'id', 'title', 'open', 'type', 'name', 'value', 'placeholder', 'colSpan', 'role', 'aria-label', 'data-label', 'aria-current', 'aria-pressed', 'aria-selected', 'aria-expanded', 'data-testid', 'data-count', 'data-tone', 'data-state', 'dateTime', 'method', 'action', 'form', 'disabled', 'checked', 'width', 'height', 'max'] as const;
/** An icon's drawing (REQ-844: the app draws the site's inline SVG icons with react-native-svg). */
const SVG_TAGS = new Set(['svg', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'g', 'ellipse', 'text', 'tspan']);
const SVG_KEEP = ['viewBox', 'd', 'fill', 'stroke', 'strokeWidth', 'strokeLinecap', 'strokeLinejoin', 'fillRule', 'clipRule', 'points', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'transform', 'opacity', 'textAnchor', 'fontSize', 'dx', 'dy', 'strokeDasharray', 'preserveAspectRatio'] as const;
const MAX_NODES = 40_000;

type Ref = { $$typeof?: symbol; $$id?: string; name?: string };
class TooBig extends Error {}

/** The module and export of a client component: "features/admin/Act.tsx#Act". */
export function clientId(t: unknown): string | null {
  const r = t as Ref | null;
  if (!r || (typeof r !== 'function' && typeof r !== 'object') || r.$$typeof !== CLIENT_REF || typeof r.$$id !== 'string') return null;
  return shortId(r.$$id);
}
/** "[project]/web/src/features/admin/Act.tsx#Act" or "file:///.../src/features/admin/Act.tsx#Act" -> "features/admin/Act.tsx#Act". */
export function shortId(id: string): string {
  const [file, exp = 'default'] = id.split('#');
  const rel = (file ?? '').replace(/\\/g, '/').replace(/^.*?\/src\//, '');
  return `${rel}#${exp || 'default'}`;
}

/** Props of a client component as plain data: children become nodes, a server action becomes its id. */
// A built site shortens the names of its functions ("f"), so an action the app answers to is known by its id, never by its
// own name: signing the staff package said "not in the app yet" on the live site only.
let named: Promise<Map<string, string>> | null = null;
const actionNames = () => (named ??= (async () => {
  const [{ signPortalPackage }, { writeWeekDrafts }, { updateBugReport }, { signOut }] = await Promise.all([import('@/server/actions/signing'), import('@/server/actions/ads'),
    import('@/server/actions/bug-reports'), import('@/server/actions/auth')]);
  return new Map(Object.entries({ signPortalPackage, writeWeekDrafts, updateBugReport, signOut }).map(([name, fn]) => [String((fn as Ref).$$id), name]));
})());
async function plain(v: unknown, st: { n: number }, depth = 0): Promise<unknown> {
  if (v === null || v === undefined || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return v ?? null;
  if (typeof v === 'bigint') return String(v);
  if (v instanceof Date) return v.toISOString();
  if (depth > 40) return null;
  if (typeof v === 'function') {
    const r = v as Ref & { $$bound?: unknown[] | null };
    if (r.$$typeof !== SERVER_REF || typeof r.$$id !== 'string') return null;
    // a server action with arguments bound by the page (signPortalPackage.bind(null, spec)): the arguments go with a
    // signature, and the app's call is refused unless they come back unchanged (boundArgs below)
    const bound = Array.isArray(r.$$bound) && r.$$bound.length ? await plain(r.$$bound, st, depth + 1) : null;
    const name = (await actionNames()).get(r.$$id) ?? '';
    return bound ? { $action: r.$$id, name, bound, sig: signBound(`${r.$$id}#${name}`, bound) } : { $action: r.$$id, name };
  }
  if (isValidElement(v)) return { $nodes: await walk(v as ReactNode, st) };
  if (Array.isArray(v)) {
    if (v.some((x) => isValidElement(x))) return { $nodes: await walk(v as ReactNode, st) };
    return Promise.all(v.map((x) => plain(x, st, depth + 1)));
  }
  if (typeof v === 'object') {
    if (typeof (v as { then?: unknown }).then === 'function') return plain(await (v as Promise<unknown>), st, depth + 1);
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[k] = await plain(x, st, depth + 1);
    return out;
  }
  return null;
}

/** One element tree as nodes, in order. */
export async function walk(node: ReactNode | Promise<ReactNode>, st: { n: number } = { n: 0 }): Promise<SNode[]> {
  const v = await node;
  if (v === null || v === undefined || typeof v === 'boolean') return [];
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'bigint') {
    const s = String(v);
    return s ? [{ t: 'text', v: s }] : [];
  }
  if (Array.isArray(v) || (typeof v === 'object' && typeof (v as Iterable<unknown>)[Symbol.iterator] === 'function' && !isValidElement(v))) {
    const out: SNode[] = [];
    for (const x of v as Iterable<ReactNode>) out.push(...(await walk(x, st)));
    return merge(out);
  }
  if (typeof v === 'object' && (v as Ref).$$typeof === LAZY) {
    const l = v as unknown as { _init: (p: unknown) => ReactNode; _payload: unknown };
    return walk(l._init(l._payload), st);
  }
  if (!isValidElement(v)) return [];
  if (++st.n > MAX_NODES) throw new TooBig();
  const el = v as { type: unknown; props: Record<string, unknown> & { children?: ReactNode } };
  const type = el.type;
  if (typeof type === 'string' && el.props.hidden === true) return [];   // a part of the page not shown (REQ-1302: another tab's)
  const props = el.props ?? {};
  if (type === Fragment || type === Suspense) return walk(props.children, st);
  if (typeof type === 'string') {
    const n: SNode = { t: 'el', tag: type, kids: [] };
    for (const k of SVG_TAGS.has(type) ? [...KEEP, ...SVG_KEEP] : KEEP) {
      const x = props[k];
      if (typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean') (n.a ??= {})[k] = x;
    }
    // a form a server action saves (Triage of a bug report): the action's name and its signed arguments, for common.formAction
    if (type === 'form' && typeof props.action === 'function') { const act = (await plain(props.action, st)) as { name?: string } | null; if (act?.name) { (n.a ??= {})['data-action'] = act.name; n.a['data-bound'] = JSON.stringify(act); } }
    if (props.style && !SVG_TAGS.has(type)) { const st1 = screenStyle(props.style); if (st1) (n.a ??= {}).style = st1; }
    if (type === 'input' || type === 'textarea' || type === 'select') {
      const dv = props.defaultValue ?? props.value;
      if (dv !== undefined && dv !== null) (n.a ??= {}).value = String(dv);
      if (props.defaultChecked) (n.a ??= {}).checked = true;
      if (props.required) (n.a ??= {}).required = true;
    }
    if (typeof props.dangerouslySetInnerHTML === 'object' && props.dangerouslySetInnerHTML) {
      const html = (props.dangerouslySetInnerHTML as { __html?: unknown }).__html;
      // JSON-LD and inline scripts are for browsers; an inline SVG is drawn by the app only as its label
      if (type !== 'script' && type !== 'style' && typeof html === 'string') n.kids.push(...htmlNodes(html));
    } else n.kids = await walk(props.children, st);
    if (type === 'script' || type === 'style' || type === 'noscript' || type === 'link' || type === 'meta') return [];
    return [n];
  }
  const cid = clientId(type);
  if (cid) {
    const { children, ...rest } = props;
    const p = (await plain(rest, st)) as Record<string, unknown>;
    // (a part of features/phone/Work.tsx says the same in its props: its website children are not run or sent)
    const kids = children === undefined || /^features\/phone\/Work\.tsx#Phone(Top|Work|Line)$/.test(cid) ? undefined : await walk(children, st);
    return [{ t: 'c', c: cid, p, ...(kids && kids.length ? { kids } : {}) }];
  }
  if (typeof type === 'object' && type) {
    const o = type as Ref & { type?: unknown; render?: (p: unknown, r: unknown) => ReactNode; _context?: unknown };
    if (o.$$typeof === MEMO) return walk({ ...(v as object), type: o.type } as ReactNode, st);
    if (o.$$typeof === FORWARD && o.render) return walk(o.render(props, null), st);
    if (o.$$typeof === PROVIDER || o.$$typeof === CONSUMER) return walk(props.children, st);
    if (o.$$typeof === LAZY) {
      const l = o as unknown as { _init: (p: unknown) => unknown; _payload: unknown };
      return walk({ ...(v as object), type: l._init(l._payload) } as ReactNode, st);
    }
    return walk(props.children, st);
  }
  if (typeof type === 'function') {
    // a server component: call it as React would (props in, elements or a promise of them out)
    return walk((type as (p: unknown) => ReactNode | Promise<ReactNode>)(props), st);
  }
  return [];
}

/** Neighbouring text nodes as one (JSX splits "Hello {name}" in two). */
function merge(ns: SNode[]): SNode[] {
  const out: SNode[] = [];
  for (const n of ns) {
    const last = out[out.length - 1];
    if (n.t === 'text' && last?.t === 'text') last.v += n.v;
    else out.push(n);
  }
  return out;
}

/** Removes the first node that matches from a tree and returns it. */
function takeOut(ns: SNode[], hit: (n: SNode) => boolean): Extract<SNode, { t: 'el' }> | null {
  for (let i = 0; i < ns.length; i++) {
    const n = ns[i]!;
    if (hit(n) && n.t === 'el') { ns.splice(i, 1); return n; }
    const kids = n.t === 'text' ? undefined : n.kids;
    const got = kids ? takeOut(kids, hit) : null;
    if (got) return got;
  }
  return null;
}

/** The digest Next puts on redirect() and notFound(). */
function nextSignal(e: unknown): { redirect?: string; status?: number } | null {
  const d = (e as { digest?: unknown } | null)?.digest;
  if (typeof d !== 'string') return null;
  if (d.startsWith('NEXT_REDIRECT')) return { redirect: d.split(';')[2] ?? '/' };
  if (d.startsWith('NEXT_HTTP_ERROR_FALLBACK') || d === 'NEXT_NOT_FOUND') return { status: Number(d.split(';')[1] ?? 404) || 404 };
  return null;
}

/** The first page head (PageHead) of a screen takes the record look, whose heading the app shows. */
function markRecordHead(nodes: SNode[]): boolean {
  for (const n of nodes) {
    if (n.t === 'text') continue;
    const c = n.t === 'el' ? n.a?.className : undefined;
    if (n.t === 'el' && typeof c === 'string' && /(^|\s)adm-head(\s|$)/.test(c)) { if (!c.includes('adm-head--record')) n.a!.className = `${c} adm-head--record`; return true; }
    if (markRecordHead(n.kids ?? [])) return true;
  }
  return false;
}

/** Which page file serves a path, with its [segment] values. */
export function matchPage(path: string): { key: string; params: Record<string, string | string[]> } | null {
  const segs = path.split('/').filter(Boolean).map((s) => { try { return decodeURIComponent(s); } catch { return s; } });
  let best: { key: string; params: Record<string, string | string[]>; score: number } | null = null;
  for (const key of Object.keys(SCREEN_PAGES)) {
    const pat = key.split('/').filter(Boolean);
    const params: Record<string, string | string[]> = {};
    let ok = true; let score = 0; let i = 0;
    for (; i < pat.length; i++) {
      const p = pat[i]!;
      const catchAll = /^\[\[?\.\.\.(.+?)\]?\]$/.exec(p);
      if (catchAll) { params[catchAll[1]!] = segs.slice(i); i = segs.length; ok = p.startsWith('[[') || segs.length > pat.length - 1; break; }
      const s = segs[i];
      if (s === undefined) { ok = false; break; }
      const dyn = /^\[(.+)\]$/.exec(p);
      if (dyn) params[dyn[1]!] = s;
      else if (p !== s) { ok = false; break; }
      else score += 2;
    }
    if (!ok || (i < segs.length && !Object.values(params).some(Array.isArray))) continue;
    if (i === pat.length && segs.length !== pat.length && !Object.values(params).some(Array.isArray)) continue;
    if (!best || score > best.score) best = { key, params, score };
  }
  return best ? { key: best.key, params: best.params } : null;
}

/** The screen of a site path ("/staff/tolls?bucket=unmatched"). */
export async function screenOf(full: string): Promise<ScreenDoc> {
  const u = new URL(full, 'https://app.invalid');
  const path = u.pathname.replace(/\/+$/, '') || '/';
  const m = matchPage(path);
  if (!m) {
    // REQ-1364: an older alert's address opens the page it moved to, as on the website
    const to = movedPath(path);
    return to ? { path, title: '', status: 307, redirect: to, nodes: [] } : { path, title: '', status: 404, nodes: [] };
  }
  const sp: Record<string, string | string[]> = {};
  for (const [k, v] of u.searchParams) { const was = sp[k]; sp[k] = was === undefined ? v : Array.isArray(was) ? [...was, v] : [was, v]; }
  const mod = await SCREEN_PAGES[m.key]!();
  const meta = (mod as { metadata?: { title?: unknown } }).metadata;
  // every settings page shares one title on the web ("Settings"): the app's title bar names the section
  const section = m.key === '/admin/settings/[section]' ? SECTIONS.find(([k]) => k === m.params.section)?.[1] : undefined;
  // the Owners page shows three lists by its ?view=, each with its own heading
  const view = m.key === '/admin/owners' ? { checklist: 'Paid and signed', agreements: 'Agreements', documents: 'Document check' }[String(sp.view ?? '')] ?? 'Owners' : undefined;
  const title = section ?? view ? String(section ?? view) : typeof meta?.title === 'string' ? meta.title.replace(/\s*[|·-]\s*CarmaCars.*$/, '') : typeof (meta?.title as { absolute?: unknown })?.absolute === 'string' ? String((meta!.title as { absolute: string }).absolute) : '';
  const Page = mod.default as (p: { params: Promise<Record<string, string | string[]>>; searchParams: Promise<typeof sp> }) => ReactNode | Promise<ReactNode>;
  const params = Promise.resolve(m.params);
  // the page inside its portal's frames (layout.tsx), as the site sends it: the frame's gates, cards and menu come too.
  // The page sits in a <cc-page> element; the frame's menu rail (.adm__rail) is taken out as the screen's menu.
  const frames = Object.keys(SCREEN_LAYOUTS).filter((k) => m.key === k || m.key.startsWith(k + '/')).sort((a, b) => b.length - a.length);
  try {
    // inside the try: a plain (not async) page that calls redirect() throws as it is called (/admin/marketing, /admin/staff)
    let el: ReactNode = createElement('cc-page', null, Page({ params, searchParams: Promise.resolve(sp) }) as ReactNode);
    for (const k of frames) el = createElement((await SCREEN_LAYOUTS[k]!()).default as (p: { params: typeof params; children?: ReactNode }) => ReactNode, { params }, el);
    const all = await withScreenPath(path + u.search, () => walk(el));
    // REQ-1039 (Dec 12): a portal's refusal page (NoAccess: "This area is for ...", the signed-in email) is a dead end in
    // the app: it answers 403 and the app sends the person to their own home instead
    if (takeOut([...all], (n) => n.t === 'el' && n.a?.['data-testid'] === 'no-access')) return { path, title, status: 403, nodes: [] };
    // one record's page (an investor, an incident, a toll): the title bar says only what kind of page it is, so its heading,
    // with the name or number and the status, is drawn as on the record pages
    if (m.key.endsWith(']')) markRecordHead(all);
    const menu = takeOut(all, (n) => n.t === 'el' && typeof n.a?.className === 'string' && /(^|\s)adm__rail(\s|$)/.test(n.a.className));
    return { path: path + u.search, title, status: 200, nodes: all, ...(menu ? { menu: menu.kids } : {}) };
  } catch (e) {
    const sig = nextSignal(e);
    if (sig?.redirect) return { path, title, status: 307, redirect: sig.redirect, nodes: [] };
    if (sig?.status) return { path, title, status: sig.status, nodes: [] };
    if (e instanceof TooBig) return { path, title, status: 413, nodes: [{ t: 'text', v: 'This page is too long for the app. Narrow it with a filter.' }] };
    throw e;
  }
}
