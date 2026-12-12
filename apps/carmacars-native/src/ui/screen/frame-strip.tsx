import { useLayoutEffect, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useNavigation } from 'expo-router';
import type { SNode } from '../../shared.ts';
import { HeadCompact } from '@/ui/clients/sframe/parts';
import { classes, type ScreenCtx } from './registry';
import { ScreenNodes } from './render';

// REQ-844: the website's portal header (Alerts, the assistant, Guide me, Report a bug, the townhall link, and the parts
// that only run: live updates, the inactivity tracker). Abbas (Dec 11): the app must not look like the website loaded in
// it, so these are icons in the app's own header bar, never a website strip over the page. Who is signed in is in
// Account; the top bar buttons are the app's tabs; the side menu is in More; the sign-out form is in Account.
const TAKE = new Set(['ad__who', 'th-link']);
const RUN = new Set(['features/staff-clock/ActivityBeat.tsx#ActivityBeat', 'features/live/realtime/LiveRefresh.tsx#LivePortal', 'features/live/realtime/LiveRefresh.tsx#LiveRefresh']);
// Messages is a tab of its own in the app, so the header does not repeat it
const DROP = new Set(['features/top-bar/TopLinks.tsx#TopLinks', 'features/messenger/MessagesButton.tsx#MessagesButton']);

function prune(n: SNode): SNode | null {
  if (n.t === 'c' && DROP.has(n.c)) return null;
  if (n.t === 'el' && (n.tag === 'form' || n.tag === 'img' || n.tag === 'svg' && classes(n).includes('ad__mark'))) return null;
  // the signed-in line ("Admin · name") and every loose word: the header shows icons only
  if (n.t === 'el' && classes(n).includes('muted')) return null;
  if (n.t === 'text') return null;
  return { ...n, kids: (n.kids ?? []).map(prune).filter((k): k is SNode => !!k) } as SNode;
}
export function frameParts(menu: SNode[] | undefined): { head: SNode[]; run: SNode[] } {
  const head: SNode[] = [], run: SNode[] = [];
  const walk = (ns: SNode[] | undefined) => {
    for (const n of ns ?? []) {
      if (n.t === 'c' && RUN.has(n.c)) { run.push(n); continue; }
      if (classes(n).some((c) => TAKE.has(c))) { const p = prune(n); if (p) head.push(p); continue; }
      if (n.t === 'c' && n.c === 'features/admin/GroupNav.tsx#GroupNav') continue;
      if (n.t !== 'text') walk(n.kids);
    }
  };
  walk(menu);
  return { head, run };
}

export function FrameStrip({ menu, ctx }: { menu: SNode[] | undefined; ctx: ScreenCtx }) {
  const { head, run } = useMemo(() => frameParts(menu), [menu]);
  const nav = useNavigation();
  useLayoutEffect(() => {
    if (!head.length) return;
    nav.setOptions({ headerRight: () => (
      <HeadCompact.Provider value>
        <View style={s.bar} testID="frame-head"><ScreenNodes nodes={head} ctx={ctx} /></View>
      </HeadCompact.Provider>
    ) });
  }, [nav, head, ctx]);
  return run.length ? <View style={s.run} testID="frame-run"><ScreenNodes nodes={run} ctx={ctx} /></View> : null;
}

const s = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingRight: 8 },
  run: { height: 0, overflow: 'hidden' }
});
