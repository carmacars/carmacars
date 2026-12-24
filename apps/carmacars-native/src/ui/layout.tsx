import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import { currentHinge, watchHinge, type Hinge } from '../../modules/carma-hinge';
import { SafeAreaView, type SafeAreaViewProps } from 'react-native-safe-area-context';
import { gutterAt, LAYOUT } from '@/shared';

// REQ-853 (Abbas, Dec 11: "Make sure it's good for iPads and duo too"): one place that says how wide the window is and
// where a dual-screen or foldable phone's hinge lies. Screens use it instead of reading the window themselves:
//   phone   under 768 points: the phone layouts
//   tablet  768 and up (an iPad upright, a Fold open, a large split view): the website's two-column layouts
//   wide    1024 and up (an iPad on its side, a dual screen spanned): the website's wide layouts
// The page frame is the website's (.wrap: --maxw plus a --gutter each side), so a big screen never stretches a phone page.

export interface Layout {
  width: number; height: number; tablet: boolean; wide: boolean; landscape: boolean;
  /** the side space of the page frame at this width (tokens.css --gutter) */ gutter: number;
  /** the widest the page's content gets (tokens.css --maxw plus the gutters) */ frame: number;
  /** columns for a list of cards: 1 on a phone, 2 on a tablet, 3 wide */ cols: number;
  /** a hinge that splits the window side by side: its left edge and width (points); null when there is none */
  split: { at: number; gap: number } | null;
}

export function useHinge(): Hinge {
  const [h, setH] = useState<Hinge>(currentHinge);
  useEffect(() => watchHinge(setH), []);
  return h;
}

export function useLayout(): Layout {
  const { width, height } = useWindowDimensions();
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
export function Columns({ children, gap = 16, colGap = 16, style }: { children: ReactNode[]; /** between rows */ gap?: number; /** between columns */ colGap?: number; style?: StyleProp<ViewStyle> }) {
  const l = useLayout();
  const list = children.filter(Boolean);
  if (l.cols <= 1) return <View style={[{ gap }, style]}>{list}</View>;
  const g = l.split ? Math.max(colGap, l.split.gap) : colGap;
  const rows: ReactNode[][] = [];
  for (let i = 0; i < list.length; i += l.cols) rows.push(list.slice(i, i + l.cols));
  return (
    <View style={[{ gap }, style]}>
      {rows.map((r, i) => (
        <View key={i} style={{ flexDirection: 'row', columnGap: g, alignItems: 'stretch' }}>
          {Array.from({ length: l.cols }, (_, k) => <View key={k} style={{ flex: 1, minWidth: 0 }}>{r[k] ?? null}</View>)}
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
  if (!l.tablet && !l.split) return <View style={{ gap }}>{a}{b}</View>;
  if (l.split) return <View style={{ flexDirection: 'row' }}><View style={{ width: l.split.at }}>{a}</View><View style={{ width: l.split.gap }} /><View style={{ flex: 1 }}>{b}</View></View>;
  return <View style={{ flexDirection: 'row', gap }}><View style={{ flex: first }}>{a}</View><View style={{ flex: 1 - first }}>{b}</View></View>;
}

/** True on a screen of the tab bar (its page ends above the bar); a pushed screen reaches the phone's bottom edge. */
export const InTabs = createContext(false);
export const useInTabs = () => useContext(InTabs);
const SafeKept = createContext(false);
/** The frame of a page: it keeps the phone's safe sides clear, once. On a tab the tab bar already holds the bottom, and a
 *  page inside another frame adds nothing: each extra time left an empty white strip that cut the content. */
export function PageSafe({ children, ...rest }: Omit<SafeAreaViewProps, 'edges'>) {
  const tab = useInTabs(); const kept = useContext(SafeKept);
  return <SafeAreaView {...rest} edges={kept ? [] : tab ? ['left', 'right'] : ['left', 'right', 'bottom']}><SafeKept.Provider value>{children}</SafeKept.Provider></SafeAreaView>;
}
