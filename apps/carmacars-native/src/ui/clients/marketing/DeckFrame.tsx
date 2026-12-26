// Mirrors web/src/features/deck/DeckFrame.tsx
import { Children, isValidElement, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Animated, PanResponder, Pressable, ScrollView, Text, View } from 'react-native';
import { useNoSwipeBack } from '@/ui/no-swipe-back';
import { Modal } from '@/ui/modal';
import * as Print from 'expo-print';
import { ImageFormat, makeImageFromView } from '@shopify/react-native-skia';
import { color, motion, radius, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { Button, Row, Small, useReducedMotion } from '@/ui/kit';
import { shareFile } from './_ui';

// The deck's frame: the slide counter, previous and next, a jump list, swipe (left and right) navigation, and Download PDF
// (the website's print to PDF, one slide per landscape page: each slide is drawn as on screen at the page's shape, taken
// as a picture, and expo-print makes one landscape page of each).
const slidesOf = (kids: ReactNode): ReactNode[] => {
  const a = Children.toArray(kids);
  const only = a.length === 1 ? a[0] : null;
  return isValidElement<{ children?: ReactNode }>(only) && Children.count(only.props.children) > 1 ? Children.toArray(only.props.children) : a;
};

export const DeckFrame: ClientComp<{ titles: string[] }> = ({ p, kids }) => {
  const titles = p.titles;
  const slides = useMemo(() => slidesOf(kids), [kids]);
  const [cur, setCur] = useState(0);
  const [jump, setJump] = useState(false);
  const shot = useRef<ComponentRef<typeof View>>(null);
  const [printing, setPrinting] = useState<number | null>(null);
  const [making, setMaking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const reduce = useReducedMotion();
  const fade = useRef(new Animated.Value(1)).current;
  const curRef = useRef(0);
  const total = titles.length;
  const go = (i: number) => {
    const k = Math.max(0, Math.min(total - 1, i));
    curRef.current = k; setCur(k);
    if (!reduce) { fade.setValue(0); Animated.timing(fade, { toValue: 1, duration: motion.base, useNativeDriver: true }).start(); }
  };
  // 13.333 x 7.5 in at 72 points an inch: the website's @page size
  const PAGE = { w: 960, h: 540 };
  const pdf = async () => {
    setMaking(true); setProblem(null);
    try {
      const pages: string[] = [];
      for (let i = 0; i < slides.length; i++) {
        setPrinting(i);
        await new Promise((r) => setTimeout(r, 120));
        const img = await makeImageFromView(shot as never);
        if (!img) throw new Error('The PDF could not be made.');
        pages.push(img.encodeToBase64(ImageFormat.JPEG, 90));
      }
      const html = `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:${PAGE.w}px ${PAGE.h}px;margin:0}body{margin:0}img{display:block;width:${PAGE.w}px;height:${PAGE.h}px;object-fit:contain;page-break-after:always}</style></head><body>${pages.map((b) => `<img src="data:image/jpeg;base64,${b}">`).join('')}</body></html>`;
      const f = await Print.printToFileAsync({ html, width: PAGE.w, height: PAGE.h });
      await shareFile(f.uri, 'application/pdf');
    } catch (e) { setProblem(e instanceof Error ? e.message : 'The PDF could not be made.'); }
    setPrinting(null); setMaking(false);
  };
  // swipe: a mostly horizontal stroke of 60 px or more
  useNoSwipeBack();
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
        <View style={{ alignItems: 'flex-start' }}><Button label="Download PDF" busy={making} onPress={() => void pdf()} testID="deck-pdf" /></View>
        {problem ? <Small style={{ color: color.red }}>{problem}</Small> : null}
      </View>
      <Animated.View {...pan.panHandlers} style={{ opacity: fade }}>{slides[cur] ?? null}</Animated.View>
      {printing !== null ? (
        // the slide being taken for the PDF, drawn off screen at the page's shape
        <View pointerEvents="none" style={{ position: 'absolute', left: -10000, top: 0 }}>
          <View ref={shot} collapsable={false} style={{ width: PAGE.w, height: PAGE.h, backgroundColor: color.white, padding: space.xl, justifyContent: 'center' }}>{slides[printing] ?? null}</View>
        </View>) : null}
      <Modal visible={jump} transparent animationType="fade" onRequestClose={() => setJump(false)}>
        <Pressable style={{ flex: 1, backgroundColor: color.scrim }} onPress={() => setJump(false)} accessibilityLabel="Close" />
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
