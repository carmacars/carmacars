import { StyleSheet, View, type ViewProps, type ViewStyle } from 'react-native';
import type { ReactNode } from 'react';
import { useSafeAreaInsets, type Edge, type EdgeInsets } from 'react-native-safe-area-context';

const ALL: readonly Edge[] = ['top', 'right', 'bottom', 'left'];
/** Keeps its content clear of the phone's edges. REQ-1323: the library's own view asks the phone itself, which on an iPhone Duo
 *  kept the side strip free a second time inside the page (ui/rail.tsx has taken it already); this one asks the app's frame. */
export function SafeAreaView({ edges = ALL, style, ...rest }: ViewProps & { edges?: readonly Edge[] }) {
  const i = useSafeAreaInsets();
  const own = (StyleSheet.flatten(style) ?? {}) as ViewStyle;
  const at = (e: Edge, axis: 'paddingVertical' | 'paddingHorizontal', side: 'paddingTop' | 'paddingRight' | 'paddingBottom' | 'paddingLeft') => Number(own[side] ?? own[axis] ?? own.padding ?? 0) + (edges.includes(e) ? i[e] : 0);
  return <View {...rest} style={[style, { paddingTop: at('top', 'paddingVertical', 'paddingTop'), paddingRight: at('right', 'paddingHorizontal', 'paddingRight'), paddingBottom: at('bottom', 'paddingVertical', 'paddingBottom'), paddingLeft: at('left', 'paddingHorizontal', 'paddingLeft') }]} />;
}
/** The edges at this place, for a part that is drawn by the page around it but stands in a dialog: there they are the dialog's own. */
export function AtEdges({ children }: { children: (i: EdgeInsets) => ReactNode }) { return <>{children(useSafeAreaInsets())}</>; }
