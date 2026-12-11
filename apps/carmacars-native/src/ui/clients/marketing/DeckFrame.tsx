// Mirrors web/src/features/deck/DeckFrame.tsx
import { Children, isValidElement, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Modal, PanResponder, Pressable, ScrollView, Text, View } from 'react-native';
import { API_URL, openSite } from '@/native';
import { color, motion, radius, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { Button, Row, Small, useReducedMotion } from '@/ui/kit';

// The deck's frame: the slide counter, previous and next, a jump list, swipe (left and right) navigation, and Download PDF
// (the website's print to PDF, one slide per landscape page: opened on the site, the phone has no print package).
const slidesOf = (kids: ReactNode): ReactNode[] => {
  const a = Children.toArray(kids);
  const only = a.length === 1 ? a[0] : null;
  return isValidElement<{ children?: ReactNode }>(only) && Children.count(only.props.children) > 1 ? Children.toArray(only.props.children) : a;
};

export const DeckFrame: ClientComp<{ titles: string[] }> = ({ p, kids, ctx }) => {
  const titles = p.titles;
  const slides = useMemo(() => slidesOf(kids), [kids]);
  const [cur, setCur] = useState(0);
  const [jump, setJump] = useState(false);
  const reduce = useReducedMotion();
  const fade = useRef(new Animated.Value(1)).current;
  const curRef = useRef(0);
  const total = titles.length;
  const go = (i: number) => {
    const k = Math.max(0, Math.min(total - 1, i));
    curRef.current = k; setCur(k);
    if (!reduce) { fade.setValue(0); Animated.timing(fade, { toValue: 1, duration: motion.base, useNativeDriver: true }).start(); }
  };
  // swipe: a mostly horizontal stroke of 60 px or more
  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 20 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
    onPanResponderRelease: (_, g) => { if (Math.abs(g.dx) >= 60) go(curRef.current + (g.dx < 0 ? 1 : -1)); }
  })).current;
  return (
    <View testID="deck" accessibilityLabel="Slides" style={{ gap: space.md }}>
      <View accessibilityRole="toolbar" style={{ gap: space.sm }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Button label="Previous" variant="outline" disabled={cur === 0} hint="Previous slide" onPress={() => go(cur - 1)} testID="deck-prev" />
          <Text accessibilityLiveRegion="polite" testID="deck-count" style={type.label}>{cur + 1} / {total}</Text>
          <Button label="Next" variant="outline" disabled={cur >= total - 1} hint="Next slide" onPress={() => go(cur + 1)} testID="deck-next" />
        </Row>
        <Pressable accessibilityRole="button" accessibilityLabel="Go to slide" onPress={() => setJump(true)} style={{ borderWidth: 1, borderColor: color.line, borderRadius: radius.sm, padding: space.md }}>
          <Text style={type.body} numberOfLines={1}>{cur + 1}. {titles[cur]}</Text>
        </Pressable>
        <Small>Swipe to move</Small>
        <View style={{ alignItems: 'flex-start' }}><Button label="Download PDF" onPress={() => void openSite(ctx.path, API_URL)} testID="deck-pdf" /></View>
      </View>
      <Animated.View {...pan.panHandlers} style={{ opacity: fade }}>{slides[cur] ?? null}</Animated.View>
      <Modal visible={jump} transparent animationType="fade" onRequestClose={() => setJump(false)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' }} onPress={() => setJump(false)} accessibilityLabel="Close" />
        <View style={{ maxHeight: '60%', backgroundColor: color.white, padding: space.lg, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg }}>
          <ScrollView>{titles.map((t, i) => (
            <Pressable key={i} accessibilityRole="button" accessibilityState={{ selected: i === cur }} onPress={() => { setJump(false); go(i); }} style={{ paddingVertical: space.md }}>
              <Text style={[type.body, i === cur && { color: color.red }]}>{i + 1}. {t}</Text>
            </Pressable>))}</ScrollView>
        </View>
      </Modal>
    </View>
  );
};
