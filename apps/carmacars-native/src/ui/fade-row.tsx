import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ScrollView, View, type ScrollViewInstance, type AccessibilityRole, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { color } from '@/theme';

// REQ-1039 (Dec 12, fresh-eyes review): a row of pills or buttons that scrolls sideways shows that it does: a soft fade at
// the edge where more is hidden (labels were cut mid-word, "Cal", "Maintenan", with no cue), and the chosen pill scrolled
// into view. One part for every sideways row (screen chips, a page's action row).
const BG = color.grouped;
/** REQ-1116: the chosen item of a row reports where it sits (onLayout) and the row scrolls it into view (Admin > Expenses
 *  opened with its own pill hidden past the edge). */
const Focus = createContext<((x: number, width: number) => void) | null>(null);
export const useFadeFocus = () => useContext(Focus);
/** One item of a sideways row that reports itself to the row when it is the chosen one. */
export function FocusItem({ on, children }: { on: boolean; children: ReactNode }) {
  const focus = useFadeFocus();
  return <View onLayout={on && focus ? (e) => focus(e.nativeEvent.layout.x, e.nativeEvent.layout.width) : undefined}>{children}</View>;
}
function Fade({ side, tint }: { side: 'left' | 'right'; tint: string }) {
  const id = `f${useId().replace(/\W/g, '')}`; // one page can hold a fade on black and one on grey
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, width: 28, [side]: 0 }}>
      <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 28 10">
        <Defs><LinearGradient id={id} x1={side === 'right' ? '0' : '1'} y1="0" x2={side === 'right' ? '1' : '0'} y2="0"><Stop offset="0" stopColor={tint} stopOpacity="0" /><Stop offset="1" stopColor={tint} stopOpacity="1" /></LinearGradient></Defs>
        <Rect x="0" y="0" width="28" height="10" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

export function FadeRow({ children, style, contentContainerStyle, tint = BG, accessibilityLabel, accessibilityRole, testID }: { children: ReactNode; style?: StyleProp<ViewStyle>; contentContainerStyle?: StyleProp<ViewStyle>; tint?: string; accessibilityLabel?: string; accessibilityRole?: AccessibilityRole; testID?: string }) {
  const [w, setW] = useState(0);
  const [cw, setCw] = useState(0);
  const [x, setX] = useState(0);
  const ref = useRef<ScrollViewInstance>(null);
  const [want, setWant] = useState<{ x: number; width: number } | null>(null);
  const focus = useCallback((ix: number, width: number) => setWant({ x: ix, width }), []);
  useEffect(() => {
    // the last 28 points lie under the fade: a chosen pill cut by it is scrolled in too
    if (!want || !w || want.x + want.width <= w - 28) return;
    ref.current?.scrollTo({ x: Math.max(0, want.x - (w - want.width) / 2), animated: false });
  }, [want, w]);
  return (
    <View style={[{ alignSelf: 'stretch', maxWidth: '100%', minWidth: 0 }, style]}>
      <ScrollView ref={ref} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={contentContainerStyle} accessibilityLabel={accessibilityLabel} accessibilityRole={accessibilityRole} testID={testID}
        onLayout={(e) => setW(e.nativeEvent.layout.width)} onContentSizeChange={(c) => setCw(c)} scrollEventThrottle={32}
        onScroll={(e) => setX(e.nativeEvent.contentOffset.x)}>
        <Focus.Provider value={focus}>{children}</Focus.Provider>
      </ScrollView>
      {x > 4 ? <Fade side="left" tint={tint} /> : null}
      {cw - w - x > 4 ? <Fade side="right" tint={tint} /> : null}
    </View>
  );
}
