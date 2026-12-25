import { useEffect, useLayoutEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useNavigation } from 'expo-router';
import type { SNode } from '../../shared.ts';
import { HeadCompact } from '@/ui/clients/sframe/parts';
import { classes, type ScreenCtx } from './registry';
import { ScreenNodes } from './render';

// REQ-844: the website's portal header (Alerts, the assistant, Guide me, Report a bug, the townhall link, and the parts
// that only run: live updates, the inactivity tracker). The owner (Dec 11): the app must not look like the website loaded in
// it, so these are never a website strip over the page: Create is a plus in the app's title bar, and the rest (the
// assistant, Guide me, Report a bug, Alerts) are rows of the More tab (Dec 12: no loose menu icons on an app). Who is signed in is in
// Account; the top bar buttons are the app's tabs; the side menu is in More; the sign-out form is in Account.
const TAKE = new Set(['adm__who', 'th-link']);
const RUN = new Set(['features/staff-clock/ActivityBeat.tsx#ActivityBeat', 'features/live/realtime/LiveRefresh.tsx#LivePortal', 'features/live/realtime/LiveRefresh.tsx#LiveRefresh']);
// Messages is a tab of its own in the app, so the header does not repeat it
const DROP = new Set(['features/top-bar/TopLinks.tsx#TopLinks', 'features/messenger/MessagesButton.tsx#MessagesButton']);

function prune(n: SNode): SNode | null {
  if (n.t === 'c' && DROP.has(n.c)) return null;
  if (n.t === 'el' && (n.tag === 'form' || n.tag === 'img' || n.tag === 'svg' && classes(n).includes('adm__mark'))) return null;
  // the signed-in line ("Admin · name") and every loose word: the header shows icons only
  if (n.t === 'el' && classes(n).includes('muted')) return null;
  if (n.t === 'text') return null;
  return { ...n, kids: (n.kids ?? []).map(prune).filter((k): k is SNode => !!k) } as SNode;
}
const CREATE = 'features/top-bar/CreateMenu.tsx#CreateMenu';
const LINK = 'components/Link.tsx#default';
const ACCOUNT_MENU = 'components/AccountMenu.tsx#AccountMenu';
export const TOOL_LINK = 'app/frame-strip#ToolLink';
export function frameParts(menu: SNode[] | undefined): { head: SNode[]; tools: SNode[]; run: SNode[] } {
  const taken: SNode[] = [], run: SNode[] = [];
  const walk = (ns: SNode[] | undefined) => {
    for (const n of ns ?? []) {
      if (n.t === 'c' && RUN.has(n.c)) { run.push(n); continue; }
      if (classes(n).some((c) => TAKE.has(c))) { const p = prune(n); if (p) taken.push(p); continue; }
      if (n.t === 'c' && n.c === 'features/admin/GroupNav.tsx#GroupNav') continue;
      if (n.t !== 'text') walk(n.kids);
    }
  };
  walk(menu);
  // the title bar keeps one action, Create (a plus, as iOS and Android apps do); the rest are rows of More
  const head: SNode[] = [], tools: SNode[] = [];
  const split = (ns: SNode[]) => {
    for (const n of ns) {
      if (n.t === 'c' && n.c === CREATE) head.push(n);
      // the account menu is only a box: its items are rows of their own (a staff portal's menu holds links: they drew as
      // empty buttons over the page, Dec 12)
      else if (n.t === 'c' && n.c === ACCOUNT_MENU) split(n.kids ?? []);
      // a header link (the Alerts bell, the plain Guide link): a named row
      else if (n.t === 'c' && n.c === LINK && typeof n.p.href === 'string') tools.push({ t: 'c', c: TOOL_LINK, p: { href: n.p.href, label: String(n.p['aria-label'] ?? n.p.title ?? '') } });
      else if (n.t === 'c') tools.push(n);
      else if (n.t === 'el') split(n.kids);
    }
  };
  split(taken);
  return { head, tools, run };
}

export function FrameStrip({ menu, ctx }: { menu: SNode[] | undefined; ctx: ScreenCtx }) {
  const { head, tools, run } = useMemo(() => frameParts(menu), [menu]);
  const nav = useNavigation();
  useLayoutEffect(() => {
    nav.setOptions({ headerRight: head.length ? () => (
      <HeadCompact.Provider value="head">
        <View style={s.bar} testID="frame-head"><ScreenNodes nodes={head} ctx={ctx} /></View>
      </HeadCompact.Provider>
    ) : undefined });
  }, [nav, head, ctx]);
  useEffect(() => { setFrameTools(tools, ctx); }, [tools, ctx]);
  return (
    <>
      {/* the tools' page side with no buttons: Guide me's coach and offer show over this page */}
      {tools.length ? <HeadCompact.Provider value="quiet"><ScreenNodes nodes={tools} ctx={ctx} /></HeadCompact.Provider> : null}
      {run.length ? <View style={s.run} testID="frame-run"><ScreenNodes nodes={run} ctx={ctx} /></View> : null}
    </>
  );
}

/** The portal frame's tools (Assistant, Guide me, Report a bug, Alerts) as rows: the More tab draws them. */
export function FrameTools({ title }: { /** wraps the rows (a heading above them); nothing is drawn before a portal page has loaded */ title: (rows: ReactNode) => ReactNode }) {
  const t = useSyncExternalStore(subscribeTools, getTools);
  if (!t || !t.nodes.length) return null;
  return title(
    <HeadCompact.Provider value="row">
      <View testID="frame-tools"><ScreenNodes nodes={t.nodes} ctx={t.ctx} /></View>
    </HeadCompact.Provider>
  );
}
type Tools = { nodes: SNode[]; ctx: ScreenCtx } | null;
let current: Tools = null;
const subs = new Set<() => void>();
function setFrameTools(nodes: SNode[], ctx: ScreenCtx) { current = { nodes, ctx }; subs.forEach((f) => f()); }
const subscribeTools = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const getTools = () => current;

const s = StyleSheet.create({
  // the title bar's own height: nothing in it may be taller (a tall part overflowed onto the page, Dec 12)
  bar: { flexDirection: 'row', alignItems: 'center', height: 44, overflow: 'hidden', paddingRight: 4 },
  run: { height: 0, overflow: 'hidden' }
});
