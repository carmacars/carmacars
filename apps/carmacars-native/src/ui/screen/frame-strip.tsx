import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import type { SNode } from '../../shared.ts';
import { color, space } from '@/theme';
import { classes, type ScreenCtx } from './registry';
import { ScreenNodes } from './render';

// REQ-844: the website's portal header on every page: who is signed in, the header links (Alerts, Profile, Academy, the
// assistant, Guide me, Report a bug), the townhall link, and the parts that only run (live updates, the inactivity
// tracker). The top bar buttons are the app's tabs and the side menu is in More, so they are left out here, as is the
// sign-out form (Account signs out).
const TAKE = new Set(['ad__who', 'th-link']);
const RUN = new Set(['features/staff-clock/ActivityBeat.tsx#ActivityBeat']);
const DROP = new Set(['features/top-bar/TopLinks.tsx#TopLinks']);

function prune(n: SNode): SNode | null {
  if (n.t === 'c' && DROP.has(n.c)) return null;
  if (n.t === 'el' && n.tag === 'form') return null;
  if (n.t === 'text') return n;
  return { ...n, kids: (n.kids ?? []).map(prune).filter((k): k is SNode => !!k) } as SNode;
}
export function frameParts(menu: SNode[] | undefined): SNode[] {
  const out: SNode[] = [];
  const walk = (ns: SNode[] | undefined) => {
    for (const n of ns ?? []) {
      if ((n.t === 'c' && RUN.has(n.c)) || classes(n).some((c) => TAKE.has(c))) { const p = prune(n); if (p) out.push(p); continue; }
      if (n.t === 'c' && n.c === 'features/admin/GroupNav.tsx#GroupNav') continue;
      if (n.t !== 'text') walk(n.kids);
    }
  };
  walk(menu);
  return out;
}

export function FrameStrip({ menu, ctx }: { menu: SNode[] | undefined; ctx: ScreenCtx }) {
  const parts = useMemo(() => frameParts(menu), [menu]);
  if (!parts.length) return null;
  return <View style={s.strip} testID="frame-strip"><ScreenNodes nodes={parts} ctx={ctx} /></View>;
}

const s = StyleSheet.create({ strip: { paddingHorizontal: space.md, paddingVertical: space.sm, gap: space.xs, backgroundColor: color.white, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line } });
