import { useState, type ReactNode } from 'react';
import { ScrollView, View, type AccessibilityRole, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

// REQ-1039 (Dec 12, fresh-eyes review): a row of pills or buttons that scrolls sideways shows that it does: a soft fade at
// the edge where more is hidden (labels were cut mid-word, "Cal", "Maintenan", with no cue), and the chosen pill scrolled
// into view. One part for every sideways row (screen chips, a page's action row).
const BG = '#F2F2F7';
function Fade({ side, tint }: { side: 'left' | 'right'; tint: string }) {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, width: 28, [side]: 0 }}>
      <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 28 10">
        <Defs><LinearGradient id={`f${side}`} x1={side === 'right' ? '0' : '1'} y1="0" x2={side === 'right' ? '1' : '0'} y2="0"><Stop offset="0" stopColor={tint} stopOpacity="0" /><Stop offset="1" stopColor={tint} stopOpacity="1" /></LinearGradient></Defs>
        <Rect x="0" y="0" width="28" height="10" fill={`url(#f${side})`} />
      </Svg>
    </View>
  );
}

export function FadeRow({ children, style, contentContainerStyle, tint = BG, accessibilityLabel, accessibilityRole, testID }: { children: ReactNode; style?: StyleProp<ViewStyle>; contentContainerStyle?: StyleProp<ViewStyle>; tint?: string; accessibilityLabel?: string; accessibilityRole?: AccessibilityRole; testID?: string }) {
  const [w, setW] = useState(0);
  const [cw, setCw] = useState(0);
  const [x, setX] = useState(0);
  return (
    <View style={[{ alignSelf: 'stretch', maxWidth: '100%', minWidth: 0 }, style]}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={contentContainerStyle} accessibilityLabel={accessibilityLabel} accessibilityRole={accessibilityRole} testID={testID}
        onLayout={(e) => setW(e.nativeEvent.layout.width)} onContentSizeChange={(c) => setCw(c)} scrollEventThrottle={32}
        onScroll={(e) => setX(e.nativeEvent.contentOffset.x)}>
        {children}
      </ScrollView>
      {x > 4 ? <Fade side="left" tint={tint} /> : null}
      {cw - w - x > 4 ? <Fade side="right" tint={tint} /> : null}
    </View>
  );
}
