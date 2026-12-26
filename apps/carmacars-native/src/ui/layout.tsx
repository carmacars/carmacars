import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import { currentHinge, watchHinge, type Hinge } from '../../modules/carma-hinge';
import { gutterAt, LAYOUT } from '@/shared';
import type { Rail } from '@/logic/rail';

// REQ-853 (the owner, Dec 11: "Make sure it's good for iPads and duo too"): one place that says how wide the window is and
// where a dual-screen or foldable phone's hinge lies. Screens use it instead of reading the window themselves:
//   phone   under 768 points: the phone layouts
//   tablet  768 and up (an iPad upright, a Fold open, a large split view): the website's two-column layouts
//   wide    1024 and up (an iPad on its side, a dual screen spanned): the website's wide layouts
// The page frame is the website's (.wrap: --maxw plus a --gutter each side), so a big screen never stretches a phone page.

/** A day's width in a calendar of 7 columns. REQ-1323: 100 / 7 comes out a hair wider than the row on some iPhones, so Saturday fell
 *  to the next line and every date stood under the wrong weekday. */
export const WEEKDAY = '14.28%';

export interface Layout {
  width: number; height: number; tablet: boolean; wide: boolean; landscape: boolean;
  /** the side space of the page frame at this width (tokens.css --gutter) */ gutter: number;
  /** the widest the page's content gets (tokens.css --maxw plus the gutters) */ frame: number;
  /** columns for a list of cards: 1 on a phone, 2 on a tablet, 3 wide */ cols: number;
  /** a hinge that splits the window side by side: its left edge and width (points); null when there is none */
  split: { at: number; gap: number } | null;
}

/** The iPhone Duo's side strip (ui/rail.tsx), or null. */
export const RailCtx = createContext<Rail | null>(null);
export const useRail = () => useContext(RailCtx);
/** The window the pages are laid out in: the phone's, less the side strip. Read at each drawing, so folding, opening and
 *  turning the phone lays the page out again. Use it instead of React Native's own. */
export function useWindow() {
  const w = useWindowDimensions();
  return { ...w, width: w.width - (useRail()?.width ?? 0) };
}

export function useHinge(): Hinge {
  const [h, setH] = useState<Hinge>(currentHinge);
  useEffect(() => watchHinge(setH), []);
  return h;
}

export function useLayout(): Layout {
  const { width, height } = useWindow();
  const hinge = useHinge();
  const tablet = width >= LAYOUT.tablet;
  const wide = width >= LAYOUT.wide;
  const gutter = tablet ? gutterAt(width) : 16;
  // a hinge that separates two screens side by side (Surface Duo spanned, a Fold's crease when it reports one)
  const split = hinge.fold && hinge.separating && hinge.vertical && typeof hinge.x === 'number' ? { at: hinge.x, gap: Math.max(hinge.width ?? 0, 24) } : null;
  return { width, height, tablet, wide, landscape: width > height, gutter, frame: LAYOUT.maxw + 2 * gutter, cols: split ? 2 : wide ? 3 : tablet ? 2 : 1, split };
}

/** The website's page frame: centred, never wider than --maxw, with the gutters on a tablet. Phones keep the full width. */
export function Frame({ children, style, padded = true }: { children: ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  const l = useLayout();
  if (!l.tablet) return <View style={style}>{children}</View>;
  return <View style={[{ width: '100%', maxWidth: l.frame, alignSelf: 'center', paddingHorizontal: padded ? l.gutter : 0 }, style]}>{children}</View>;
}

/**
 * Cards laid out in the layout's columns (1, 2 or 3), each the same width. On a dual screen spanned the two columns sit
 * one on each screen, with the hinge as the gap between them, so nothing is drawn under it.
 */
export function Columns({ children, gap = 16, colGap = 16, least = 0, style }: { children: ReactNode[]; /** the narrowest a column may be: fewer columns below it (a row with a photo, a name and a price needs 420) */ least?: number; /** between rows */ gap?: number; /** between columns */ colGap?: number; style?: StyleProp<ViewStyle> }) {
  const l = useLayout();
  const list = children.filter(Boolean);
  const cols = l.split || !least ? l.cols : Math.min(l.cols, Math.max(1, Math.floor(l.width / least)));
  if (cols <= 1) return <View style={[{ gap }, style]}>{list}</View>;
  const g = l.split ? Math.max(colGap, l.split.gap) : colGap;
  const rows: ReactNode[][] = [];
  for (let i = 0; i < list.length; i += cols) rows.push(list.slice(i, i + cols));
  return (
    <View style={[{ gap }, style]}>
      {rows.map((r, i) => (
        <View key={i} style={{ flexDirection: 'row', columnGap: g, alignItems: 'stretch' }}>
          {Array.from({ length: cols }, (_, k) => <View key={k} style={{ flex: 1, minWidth: 0 }}>{r[k] ?? null}</View>)}
        </View>
      ))}
    </View>
  );
}

/**
 * Two panes side by side on a tablet or a spanned dual screen (a list and what is open, a form and its summary), one
 * above the other on a phone. A hinge becomes the gap between the panes; otherwise the first pane takes `first` of the width.
 */
export function Panes({ a, b, first = 0.5, gap = 24 }: { a: ReactNode; b: ReactNode; first?: number; gap?: number }) {
  const l = useLayout();
  // the same three boxes at every width, so what is typed or open in a pane stays when the phone is folded or turned
  const side = l.tablet || !!l.split;
  return (
    <View style={side ? { flexDirection: 'row', gap: l.split ? 0 : gap } : { gap }}>
      <View style={l.split ? { width: l.split.at } : side ? { flex: first } : null}>{a}</View>
      {l.split ? <View key="hinge" style={{ width: l.split.gap }} /> : null}
      <View key="b" style={l.split ? { flex: 1 } : side ? { flex: 1 - first } : null}>{b}</View>
    </View>
  );
}

/** True on a screen of the tab bar (its page ends above the bar); a pushed screen reaches the phone's bottom edge. */
export const InTabs = createContext(false);
export const useInTabs = () => useContext(InTabs);
