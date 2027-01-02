import Svg, { Defs, LinearGradient, RadialGradient, Rect as SvgRect, Stop, SvgXml } from 'react-native-svg';
import { InPage } from '@/ui/head';
import { Children, cloneElement, createContext, Fragment, isValidElement, useContext, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { ActivityIndicator, Animated, Dimensions, Easing, Platform, Pressable, StyleSheet, Switch, Text, TextInput, useWindowDimensions, View, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';
import { btn, color, font, motion, radius, shadow, space, textSize, TITLE, TOUCH, type } from '@/theme';
import { FadeRow, FocusItem } from '@/ui/fade-row';
import { useLayout } from '@/ui/layout';
import { IconTile, Nothing, RAISED } from '@/ui/look';
import type { IconName } from '@/ui/icons';
import { MARK_SVG, PAGE_ENTER } from '@/shared';
import { Shimmer, useCountBusy } from '@/ui/loader';
import { keep } from '@/logic/keep';
import { reloadAllLoaded } from '@/app-state';
import { PullActions } from '@/ui/screen/pull-actions';

// The app's own controls, in the website's design kit (docs/style-guide.md: pill buttons, 16 px cards with a hairline and
// a soft shadow, bordered chips black when chosen, status badges as words; REQ-844). Every control is at least 48 high,
// carries its role and state for VoiceOver and TalkBack, and moves only when the phone allows motion.

export { useReducedMotion } from '@/ui/motion';
import { useReducedMotion } from '@/ui/motion';
import { SpeakButton } from '@/ui/speak';
import { PlainPressable } from '@/touch';
import { DropIn, FillBar, Tick, WorkBar } from '@/ui/moves';
import { justWorked } from '@/logic/acted';
import { doneWord } from '@/shared';

/** REQ-1039: the site's scroll reveal (Effects.tsx REVEAL): content still below the screen rises in once when it scrolls
 *  into view (at the screen's edge: 12% up, like the site, left a blank card over the tab bar). A scroll view gives its children this to listen to. */
type Viewport = { on: (fn: () => void) => () => void };
const ViewportCtx = createContext<Viewport | null>(null);
export function useViewport() {
  const fns = useRef(new Set<() => void>()).current;
  const vp = useRef<Viewport>({ on: (fn) => { fns.add(fn); return () => { fns.delete(fn); }; } }).current;
  return { vp, onScroll: () => fns.forEach((f) => f()), Provider: ViewportCtx.Provider };
}

/** Content that arrives with a short fade and a small rise, when it comes into view; with Reduce Motion it is simply there. */
export function Appear({ children, delay = 0, style }: { children: ReactNode; delay?: number; style?: StyleProp<ViewStyle> }) {
  const reduce = useReducedMotion();
  const vp = useContext(ViewportCtx);
  const v = useRef(new Animated.Value(0)).current;
  const box = useRef<ComponentRef<typeof View>>(null);
  const [seen, setSeen] = useState(!vp);
  useEffect(() => {
    if (seen || reduce || !vp) { if (!seen) setSeen(true); return; }
    let off = () => {};
    const check = () => box.current?.measureInWindow?.((_x: number, y: number, _w: number, h: number) => {
      const win = Platform.OS === 'web' && typeof window !== 'undefined' ? window.innerHeight : Dimensions.get('window').height;
      if (h > 0 || y > 0 ? y < win : true) { off(); setSeen(true); }
    });
    off = vp.on(check);
    // again once the pictures above have their height, and when the phone is turned, opened or folded: a part on the screen is never blank
    const t = [30, 700].map((ms) => setTimeout(check, ms));
    const turned = Dimensions.addEventListener('change', () => { t.push(setTimeout(check, 100)); });
    return () => { t.forEach(clearTimeout); turned.remove(); off(); };
  }, [seen, reduce, vp]);
  useEffect(() => {
    if (reduce) { v.setValue(1); return; }
    if (!seen) return;
    const a = Animated.timing(v, { toValue: 1, duration: motion.base, delay, useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [reduce, delay, v, seen]);
  return <Animated.View ref={box} style={[/* a form opened inside a row of buttons stays inside the screen */ { maxWidth: '100%' }, style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [reduce ? 0 : motion.rise, 0] }) }] }]}>{children}</Animated.View>;
}

/** REQ-1039: a screen arrives like a page of the site (motion.css page-enter: 300 ms, a 10 px rise, tokens PAGE_ENTER). */
function PageEnter({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce) { v.setValue(1); return; }
    const a = Animated.timing(v, { toValue: 1, duration: PAGE_ENTER.ms, easing: Easing.bezier(0.2, 0.7, 0.1, 1), useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [reduce, v]);
  return <Animated.View style={{ flexGrow: 1, opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [reduce ? 0 : PAGE_ENTER.rise, 0] }) }] }}>{children}</Animated.View>;
}

/** The screen's scroll position control: a child jumps to a y it measured with onLayout (a web page's #anchor). */
const ScrollCtx = createContext<{ scrollTo: (y: number) => void } | null>(null);
/** REQ-998: a signed-in portal screen (Trips, Account, an owner's or investor's tab) is an iOS grouped list: a grey
 *  background with white, borderless 12 pt cards. Screen grouped sets it; Card and Notice read it. */
export const GROUPED_BG = color.grouped;
const GroupedCtx = createContext(false);
export const useGrouped = () => useContext(GroupedCtx);
/** REQ-845: a grouped screen drawn by the shared pull-down (screen/pull-actions.tsx) instead of Screen. */
export const GroupedProvider = GroupedCtx.Provider;
/** Cards straight on the grey page of a portal: no border and no shadow (a card inside a card keeps its line). */
const FlatCtx = createContext(false);
export const FlatCards = FlatCtx.Provider;
/** Every box a value is chosen or typed in: one height, one corner, one grey. */
export const FIELD_BOX: ViewStyle = { minHeight: TOUCH + 2, borderRadius: radius.sm, borderWidth: 1.5, borderColor: color.line, backgroundColor: color.field, paddingHorizontal: space.md };
/** Words of a text part, with booking and phone numbers kept on one line. */
const kept = (c: ReactNode): ReactNode => (typeof c === 'string' ? keep(c) : Array.isArray(c) && c.some((x) => typeof x === 'string' && keep(x) !== x) ? Children.map(c, (x) => (typeof x === 'string' ? keep(x) : x)) : c);
export const useScrollTo = () => useContext(ScrollCtx)?.scrollTo ?? ((_y: number) => undefined);

export function Screen({ children, onRefresh, refreshing = false, footer, padded = true, testID, grouped = false }: { children: ReactNode; onRefresh?: () => void; refreshing?: boolean; footer?: ReactNode; padded?: boolean; testID?: string; grouped?: boolean }) {
  const scrollApi = useRef<((y: number) => void) | null>(null);
  const jump = useRef({ scrollTo: (y: number) => scrollApi.current?.(y) }).current;
  // REQ-853: on an iPad or a spanned dual screen a padded screen sits in the website's page frame (centred, --maxw wide,
  // --gutter at the sides), never a phone screen stretched across the glass
  const l = useLayout();
  const view = useViewport();
  // the same box at every width: with it only on a wide screen, turning an iPhone or opening a Duo built the page anew, and what
  // was typed was gone (Jan 2)
  const frame: ViewStyle | false = padded && l.tablet && { width: '100%', maxWidth: l.frame, alignSelf: 'center', paddingHorizontal: l.gutter };
  // REQ-1251 (the owner, Dec 16: "the refresh thing isn't working on every page"): every screen takes the branded pull-down
  // (screen/pull-actions.tsx). A screen with no reload of its own reloads every read now on screen.
  const [pulled, setPulled] = useState(false);
  const own = !!onRefresh;
  const refresh = own ? onRefresh : () => { setPulled(true); reloadAllLoaded(); setTimeout(() => setPulled(false), 900); };
  return (
    <PullActions onRefresh={refresh} refreshing={own ? refreshing : pulled} testID={testID} grouped={grouped} scrollApi={scrollApi} onScrollTick={view.onScroll}
      contentStyle={padded ? (l.tablet ? { paddingVertical: space.lg, paddingBottom: space.xxl } : s.pad) : undefined} padded={padded}
      rawFooter footer={footer ? <View style={[s.footer, frame ? { alignItems: 'center' } : null]}><View style={{ width: '100%', maxWidth: frame ? 720 : undefined }}>{footer}</View></View> : undefined}>
      <view.Provider value={view.vp}><ScrollCtx.Provider value={jump}><PageEnter><View style={frame || { flexGrow: 1 }}>{children}</View></PageEnter></ScrollCtx.Provider></view.Provider>
    </PullActions>
  );
}

export const H1 = ({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) => <Text accessibilityRole="header" style={[TITLE, style]}>{kept(children)}</Text>;
export const H2 = ({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) => <Text accessibilityRole="header" style={[type.h2, { marginTop: space.lg, marginBottom: space.sm }, style]}>{kept(children)}</Text>;
export const H3 = ({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) => <Text style={[type.h3, style]}>{kept(children)}</Text>;
export const P = ({ children, style, testID }: { children: ReactNode; style?: StyleProp<TextStyle>; testID?: string }) => <Text testID={testID} style={[type.body, { marginBottom: space.sm }, style]}>{kept(children)}</Text>;
export const Small = ({ children, style, testID, accessibilityLiveRegion }: { children: ReactNode; style?: StyleProp<TextStyle>; testID?: string; accessibilityLiveRegion?: 'none' | 'polite' | 'assertive' }) => <Text testID={testID} accessibilityLiveRegion={accessibilityLiveRegion} style={[type.small, style]}>{kept(children)}</Text>;

type Variant = 'primary' | 'dark' | 'light' | 'outline' | 'ghost' | 'danger' | 'text';
const AnimatedPressable = Animated.createAnimatedComponent(PlainPressable);
/** r49 (reel 8, every state): a press sinks the control a little (the site's scale 0.97, tokens BUTTON.pressScale) with a
 *  spring that a release interrupts at once; with Reduce Motion only the colour changes. */
function usePress(depth: number = btn.pressScale) {
  const reduce = useReducedMotion();
  const scale = useRef(new Animated.Value(1)).current;
  const [pressed, setPressed] = useState(false);
  const to = (v: number) => { if (!reduce) Animated.spring(scale, { toValue: v, speed: 40, bounciness: 0, useNativeDriver: true }).start(); };
  return { pressed, reduce, transform: [{ scale }], onPressIn: () => { setPressed(true); to(depth); }, onPressOut: () => { setPressed(false); to(1); } };
}
/** REQ-1039: the site's tap ripple (motion.css .btn.is-ripple): a circle of the label's colour grows from the finger and
 *  fades in 300 ms. None with Reduce Motion. */
function useRipple(reduce: boolean) {
  const grow = useRef(new Animated.Value(0)).current;
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const start = (x: number, y: number) => {
    if (reduce) return;
    setAt({ x, y }); grow.setValue(0);
    Animated.timing(grow, { toValue: 1, duration: btn.ripple.ms, useNativeDriver: true }).start(() => setAt(null));
  };
  const draw = (tint: string) => at ? <Animated.View pointerEvents="none" style={{ position: 'absolute', left: at.x - 6, top: at.y - 6, width: 12, height: 12, borderRadius: 6, backgroundColor: tint,
    opacity: grow.interpolate({ inputRange: [0, 1], outputRange: [btn.ripple.opacity, 0] }), transform: [{ scale: grow.interpolate({ inputRange: [0, 1], outputRange: [0, btn.ripple.scale] }) }] }} /> : null;
  return { start, draw };
}
/** The site's .btn from the shared tokens: primary (red), dark (black), light (white), outline (.btn--ghost: a black
 *  1.5 line), ghost (.btn--quiet), danger and text (a red word). Sizes sm 44, md 48, lg 56; a disabled button is grey
 *  (grey-200 fill, grey-600 words) as on the site; a big primary stands on the 3D ledge the press squashes. */
export function Button({ label, say, onPress, variant = 'primary', busy = false, disabled = false, hint, testID, style, textStyle, size = 'md', flat = false }: { label: string; /** what a screen reader says, when it is not the label */ say?: string; onPress: () => void; variant?: Variant; busy?: boolean; disabled?: boolean; hint?: string; testID?: string; style?: StyleProp<ViewStyle>; textStyle?: StyleProp<TextStyle>;
  /** sm: the site's .btn--sm (44 pt under a finger), lg: .btn--lg */ size?: 'sm' | 'md' | 'lg'; /** no 3D ledge (buttons inside lists and cards) */ flat?: boolean }) {
  const off = disabled || busy;
  const press = usePress();
  const { done, pressed } = useDone(busy, label);
  const ripple = useRipple(press.reduce);
  const grey = disabled && !busy && variant !== 'text' && variant !== 'ghost';
  const fill = grey ? btn.disabled.bg : variant === 'primary' ? color.red : variant === 'dark' ? color.black : variant === 'light' ? color.white : 'transparent';
  const pressedFill = variant === 'primary' ? btn.pressed.primary : variant === 'dark' ? btn.pressed.dark : variant === 'light' ? btn.pressed.light : btn.pressed.ghost;
  const text = grey || (disabled && !busy) ? btn.disabled.fg : variant === 'primary' || variant === 'dark' ? color.white : variant === 'danger' || variant === 'text' ? color.red : color.black;
  const ledge = variant === 'primary' && !off && !flat && size !== 'sm' && !press.reduce;
  const line = grey ? btn.disabled.bg : variant === 'danger' ? color.red : variant === 'outline' ? color.black : null;
  return (
    <AnimatedPressable testID={testID} accessibilityRole="button" accessibilityLabel={say ?? label} accessibilityHint={hint} accessibilityState={{ disabled: off, busy }} disabled={off}
      onPressIn={(e) => { press.onPressIn(); if (variant !== 'text') ripple.start(e.nativeEvent.locationX, e.nativeEvent.locationY); }} onPressOut={press.onPressOut} hitSlop={4}
      onPress={() => { if (Platform.OS !== 'web') void Haptics.selectionAsync().catch(() => undefined); pressed(); onPress(); }}
      style={[s.button, { minHeight: btn.height[size], paddingHorizontal: btn.padX[size] }, { backgroundColor: press.pressed && !off ? pressedFill : fill },
        line ? { borderWidth: btn.border, borderColor: line } : null,
        // the website's 3D ledge under a primary button (motion-kit.css, the button reel): the press squashes it
        ledge ? (press.pressed ? s.ledgeDown : s.ledge) : null,
        size === 'sm' ? s.buttonSm : null, variant === 'text' ? s.buttonText : null,
        style, { transform: press.pressed && ledge ? [...press.transform, { translateY: btn.ledge }] : press.transform }]}>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius.pill, overflow: 'hidden' }]}>{ripple.draw(text)}{busy ? <WorkBar tint={text} /> : null}</View>
      {/* busy: the label stays (the button keeps its width and says what it is doing), a small spinner before it */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, maxWidth: '100%' }}>
        {busy ? <ActivityIndicator color={text} size="small" /> : null}
        <Text style={[type.button, { fontSize: variant === 'text' ? btn.fontSize.sm + 1 : btn.fontSize[size] }, { color: text, opacity: busy ? 0.85 : 1, textAlign: variant === 'text' ? 'left' : 'center', flexShrink: 1 }, textStyle]}>{keep(label)}</Text>
      </View>
      {/* the site's success morph: the tick and the word stand over the label for a moment, so nothing around the button moves */}
      {done ? <DropIn style={[StyleSheet.absoluteFill, s.done, variant === 'text' && { backgroundColor: color.white, justifyContent: 'flex-start' }]}>
        <Tick size={16} tint={variant === 'text' ? color.ok : color.white} /><Text accessibilityLiveRegion="polite" numberOfLines={1} style={[type.button, { fontSize: btn.fontSize[size], color: variant === 'text' ? color.ok : color.white }]}>{done}</Text>
      </DropIn> : null}
    </AnimatedPressable>
  );
}

/** The word a button shows for a moment once what it did has worked ("Save" says "Saved"), as the website's. */
function useDone(busy: boolean, label: string) {
  // only the button that was pressed: Approve and Refuse work under one busy flag
  const at = useRef(0); const mine = useRef(false);
  const [done, setDone] = useState<string | null>(null);
  const was = useRef({ busy, label });
  useEffect(() => {
    const before = was.current; was.current = { busy, label };
    if (busy) { if (!before.busy) mine.current = Date.now() - at.current < 500; was.current.label = before.label; setDone(null); return; } // the word it had before it said "Saving"
    if (!before.busy || !mine.current || !justWorked()) return;
    const word = doneWord(before.label) ?? doneWord(label);
    if (!word) return;
    setDone(word);
    if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
  }, [busy, label]);
  useEffect(() => { if (!done) return; const t = setTimeout(() => setDone(null), 1100); return () => clearTimeout(t); }, [done]);
  return { done, pressed: () => { at.current = Date.now(); } };
}

/** r50: the error nudge (as the website's, src/portable/motion): a short shake when an error appears, 4 oscillations in
 *  280 ms, with the phone's error haptic; with Reduce Motion only the colour and the haptic. */
function useNudge(error: string | null | undefined) {
  const reduce = useReducedMotion();
  const x = useRef(new Animated.Value(0)).current;
  const was = useRef(error);
  useEffect(() => {
    const fresh = !!error && error !== was.current;
    was.current = error;
    if (!fresh) return;
    if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
    if (reduce) return;
    const step = (v: number) => Animated.timing(x, { toValue: v, duration: 56, useNativeDriver: true });
    Animated.sequence([step(-6), step(4.8), step(-3.3), step(1.8), step(0)]).start();
  }, [error, reduce, x]);
  return x;
}

export function Field({ label, error, help, labelStyle, ...input }: { label: string; error?: string | null; help?: string; labelStyle?: StyleProp<TextStyle> } & TextInputProps) {
  const [focus, setFocus] = useState(false);
  const shake = useNudge(error);
  return (
    <Animated.View style={{ marginBottom: space.md, transform: [{ translateX: shake }] }}>
      <Text style={[type.label, { marginBottom: space.xs }, labelStyle]}>{label}</Text>
      <TextInput accessibilityLabel={label} accessibilityHint={error ?? help} placeholderTextColor={color.muted} returnKeyType={input.multiline ? undefined : 'done'} {...input}
        onFocus={(e) => { setFocus(true); input.onFocus?.(e); }} onBlur={(e) => { setFocus(false); input.onBlur?.(e); }}
        style={[s.input, focus && { borderColor: color.ink }, !!error && { borderColor: color.red }, input.multiline && { minHeight: 96, textAlignVertical: 'top', paddingTop: space.md }, input.style]} />
      {error ? <DropIn><Text accessibilityLiveRegion="polite" style={[type.small, { color: color.red, marginTop: space.xs }]}>{error}</Text></DropIn> : help ? <Text style={[type.small, { marginTop: space.xs }]}>{help}</Text> : null}
      {/* REQ-1190: a long text box (3 lines or more) also takes a spoken answer */}
      {input.multiline && input.editable !== false && !input.secureTextEntry && typeof input.value === 'string' && input.onChangeText && (input.numberOfLines ?? 4) >= 3
        ? <View style={{ marginTop: space.sm }}><SpeakButton value={input.value} max={input.maxLength} onText={input.onChangeText} /></View> : null}
    </Animated.View>
  );
}

export function Card({ children, onPress, style, label, testID }: { children: ReactNode; onPress?: () => void; style?: StyleProp<ViewStyle>; label?: string; testID?: string }) {
  const flat = useContext(FlatCtx);
  const grouped = useGrouped() || flat;
  // a heading that opens the card has the card's own padding over it, not its space from what came before as well
  const all = Children.toArray(children); const top = all[0];
  const inside = isValidElement<{ style?: StyleProp<TextStyle> }>(top) && top.type === H2 ? [cloneElement(top, { style: [{ marginTop: 0 }, top.props.style] }), ...all.slice(1)] : children;
  const body = flat ? <FlatCards value={false}>{inside}</FlatCards> : inside;
  if (!onPress) return <View style={[s.card, grouped && s.cardGrouped, style]} testID={testID}>{body}</View>;
  return <CardPress testID={testID} label={label} onPress={onPress} style={[grouped && s.cardGrouped, style]}>{body}</CardPress>;
}
function CardPress({ children, onPress, style, label, testID }: { children: ReactNode; onPress: () => void; style?: StyleProp<ViewStyle>; label?: string; testID?: string }) {
  const press = usePress(0.985);
  return <AnimatedPressable testID={testID} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} onPressIn={press.onPressIn} onPressOut={press.onPressOut}
    style={[s.card, style, press.pressed && { backgroundColor: color.field }, { transform: press.transform }]}>{children}</AnimatedPressable>;
}

/** The red glow in the corner of the website's dark hero panels (admin-ui.css .adm-today::before, the renter's Now panel):
 *  radial-gradient(90% 120% at 100% 0%, rgb(208 17 27 / 0.28), transparent 60%). Put it first inside a dark View with
 *  overflow hidden; it draws behind the rest and takes no touches. */
export function Glow({ id = 'glow', tone = 'corner' }: { id?: string; tone?: 'corner' | 'red' | 'shade' }) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 100">
        <Defs>
          {tone === 'shade' ? (
            // over the top of a photo, so the bar's white buttons are read on a white wall too
            <LinearGradient id={id} x1="0" y1="0" x2="0" y2="100" gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor={color.black} stopOpacity={0.62} />
              <Stop offset="1" stopColor={color.black} stopOpacity={0} />
            </LinearGradient>
          ) : tone === 'red' ? (
            // the brand's red panel (the pull to refresh band, the site's red hero buttons): deep red to red, corner to corner
            <LinearGradient id={id} x1="0" y1="0" x2="100" y2="100" gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor="#8E0A12" stopOpacity={1} />
              <Stop offset="1" stopColor={color.red} stopOpacity={1} />
            </LinearGradient>
          ) : (
            <RadialGradient id={id} cx="100" cy="0" rx="90" ry="120" fx="100" fy="0" gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor={color.red} stopOpacity={0.28} />
              <Stop offset="0.6" stopColor={color.red} stopOpacity={0} />
            </RadialGradient>
          )}
        </Defs>
        <SvgRect x="0" y="0" width="100" height="100" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

/** The portal hero (portal-ui PortalHero), one for every portal home the app draws itself (owner, investor): a black
 *  panel with the red corner glow, the kicker, the name or greeting, the lead, then the figures as glass tiles and any
 *  chart (the owner Dec 12 02:00Z: "gradients and black are ok in some places"). */
export function PortalHero({ kicker, title, lead, stats, media, children, testID, mark = false }: { kicker: string; title: string; lead?: string | null; stats?: ReactNode; media?: ReactNode; children?: ReactNode; testID?: string; mark?: boolean }) {
  return (
    <Appear style={s.hero}>
      <Glow id={`glow-${testID ?? 'hero'}`} />
      <View testID={testID}>
        {mark ? <View style={{ marginBottom: space.md }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><SvgXml xml={MARK_SVG} width={44} height={44} /></View> : null}
        <Text style={type.eyebrow}>{kicker}</Text>
        <Text accessibilityRole="header" style={[type.d1, { color: color.white, marginTop: space.xs }]} testID={testID === 'investor-hero' ? 'investor-name' : undefined}>{title}</Text>
        {lead ? <Text style={[type.body, { color: color.quiet, marginTop: space.sm }]}>{lead}</Text> : null}
        {stats ? <View style={{ gap: space.sm, marginTop: space.lg }}>{stats}</View> : null}
        {media ? <View style={{ marginTop: space.lg }}>{media}</View> : null}
        {children}
      </View>
    </Appear>
  );
}

/** The website's alert (core.css .alert): a grey box with a 4 px bar on the left and a round black mark (i, a tick, or
 *  ! in red for a problem), the title in the semibold body face, the words beside the mark. A warning is white with a
 *  black outline. Colour is never the only signal: the mark and the words say it too. */
/** Words in a box: one Text for a sentence, also one with a link or an amount in it ("Sign the agreement first: {link}."),
 *  else the parts as they are. REQ-1281: a sentence in several pieces stood in the box with no Text and closed the app. */
export function Words({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  const words = (n: ReactNode): boolean => Children.toArray(n).some((c) => typeof c === 'string' || typeof c === 'number' || (isValidElement<{ children?: ReactNode }>(c) && c.type === Fragment && words(c.props.children)));
  return words(children) ? <Text style={style}>{kept(children)}</Text> : <>{children}</>;
}
export function Notice({ tone = 'info', children, title, testID }: { tone?: 'info' | 'ok' | 'warn' | 'bad'; children?: ReactNode; title?: string; testID?: string }) {
  const bad = tone === 'bad';
  const grouped = useGrouped();
  if (!title && (children == null || children === '' || children === false)) return null; // a tick in an empty box says nothing (a request nobody claimed)
  return (
    <DropIn><View testID={testID} accessibilityRole={bad ? 'alert' : undefined} accessibilityLiveRegion={bad ? 'assertive' : 'polite'}
      style={[s.notice, bad && { borderLeftColor: color.red, backgroundColor: color.redSoft }, tone === 'warn' && s.noticeWarn, grouped && s.noticeGrouped, grouped && bad && { backgroundColor: color.redSoft }]}>
      <View style={[s.mark, bad && { backgroundColor: color.red }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {tone === 'ok' ? <Tick />
          : <Text style={s.markText}>{tone === 'info' ? 'i' : '!'}</Text>}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        {title ? <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{title}</Text> : null}
        <Words style={[type.body, { fontSize: 14, lineHeight: 21, color: color.ink }]}>{children}</Words>
      </View>
    </View></DropIn>
  );
}

/** A filter chip: 34 pt, white with a fine line inside its edge, black when chosen, on the white and the grey pages alike (REQ-998 design pass). Every chip row of the app uses it. */
export const CHIP: ViewStyle = { maxWidth: '100%', minHeight: 34, paddingHorizontal: 14, paddingVertical: 6, borderRadius: radius.pill, borderWidth: 1, borderColor: color.fillLine, alignItems: 'center', justifyContent: 'center', backgroundColor: color.white };
export function Chip({ label, on, onPress, testID }: { label: string; on: boolean; onPress: () => void; testID?: string }) {
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={label} onPress={onPress} hitSlop={6}
      style={[s.chip, on && { backgroundColor: color.black, borderColor: color.black }]}>
      <Text style={[type.label, { color: on ? color.white : color.ink, flexShrink: 1, textAlign: 'center' }]}>{label}</Text>
    </Pressable>
  );
}
export function Check({ label, say, on, onChange, error, testID, sw }: { label: string; /** what a screen reader says, when the label alone is not enough */ say?: string; on: boolean; onChange: (v: boolean) => void; error?: string | null; testID?: string; /** the site draws this one as its on/off switch (input.switch) */ sw?: boolean }) {
  // the box stays level with the first line of its words at any text size (the app's text grows to 1.5 times, src/rn.js)
  const line = (type.body.lineHeight ?? 25) * Math.min(1.5, Math.max(1, useWindowDimensions().fontScale || 1));
  return (
    <Pressable testID={testID} accessibilityRole={sw ? 'switch' : 'checkbox'} accessibilityState={{ checked: on }} accessibilityLabel={say ?? label} onPress={() => onChange(!on)} style={s.check}>
      {sw ? <Switch style={{ marginTop: Math.max(0, (line - 26) / 2) }} value={on} onValueChange={onChange} accessibilityElementsHidden importantForAccessibility="no" />
        : <View style={[s.box, { marginTop: Math.max(0, (line - 26) / 2) }, on && { backgroundColor: color.red, borderColor: color.red }, !!error && { borderColor: color.red }]}>{on ? <Tick /> : null}</View>}
      <View style={{ flexShrink: 1 }}>
        <Text style={type.body}>{label}</Text>
        {error ? <Text style={[type.small, { color: color.red }]}>{error}</Text> : null}
      </View>
    </Pressable>
  );
}
/** The website's tab row (ui-kit.css segmented control): a grey track, the open tab black with a red line, its count in a red pill.
 *  Tabs only: filters stay chips. */
export function SegTabs<K extends string>({ items, current, onPick, style }: { items: ReadonlyArray<{ key: K; label: string; count?: string | number; testID?: string }>; current: K | null; onPick: (k: K) => void; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[s.segTabs, style]}>
      {/* one line that slides: on a phone five tabs wrapped into a grey block, the open one a circle */}
      <FadeRow tint={color.track} contentContainerStyle={{ gap: 2 }} accessibilityRole="tablist">
      {items.map((i) => {
        const on = i.key === current;
        return (
          <FocusItem key={i.key} on={on}><Pressable testID={i.testID} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={i.count ? `${i.label}, ${i.count} waiting` : i.label}
            onPress={() => onPick(i.key)} style={[s.segTab, on && s.segTabOn]}>
            <Text style={[type.label, { color: on ? color.white : color.muted }]}>{i.label}</Text>
            {i.count ? <View style={s.segCount}><Text style={[type.small, { color: color.white, fontSize: textSize.cap }]}>{i.count}</Text></View> : null}
          </Pressable></FocusItem>);
      })}
      </FadeRow>
    </View>
  );
}
/** Small words beside a button go to a second line; they ran off the screen ("Last saved Jan 1, 10:"). */
export const Row = ({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) => <View style={[{ flexDirection: 'row', alignItems: 'center', gap: space.sm }, style]}>{Children.map(children, (c) => (isValidElement(c) && c.type === Small ? <View style={{ flexShrink: 1, minWidth: 0 }}>{c}</View> : c))}</View>;
export const Wrap = ({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) => <View style={[{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }, style]}>{children}</View>;
export const Line = () => <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: color.line, marginVertical: space.md }} />;
export const Pair = ({ k, v, strong }: { k: string; v: string; strong?: boolean }) => (
  <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md, paddingVertical: 5 }}>
    <Text style={[type.body, { color: color.muted, flexShrink: 0, maxWidth: '45%' }]}>{k}</Text>
    <Text style={[type.body, { color: color.ink, fontFamily: strong ? font.displayHeavy : font.medium, textAlign: 'right', flexShrink: 1, minWidth: 0, fontVariant: ['tabular-nums'] }]}>{v}</Text>
  </View>
);
/** mid: beside words in a row that centres its parts. */
export const Badge = ({ label, tone = 'dark', mid }: { label: string; tone?: 'dark' | 'red' | 'ok' | 'muted'; mid?: boolean }) => (
  // (one word never breaks: "Confirmed" stood as "Confirme" and "d" beside a long car name)
  <View style={[s.badge, !/\s/.test(label.trim()) && { flexShrink: 0 }, mid && { alignSelf: 'center' }, { backgroundColor: tone === 'red' ? color.red : tone === 'ok' ? color.ok : tone === 'muted' ? color.line : color.black }]}>
    <Text style={{ fontSize: 12, fontFamily: font.semi, color: tone === 'muted' ? color.ink : color.white }}>{label}</Text>
  </View>
);
/** r49 (reel 10): loading is a skeleton in the shape of what is coming: raised rows (a picture, two lines, a figure), car
 *  cards with their photo, or a form; it shimmers, and holds still with Reduce Motion. The label is what VoiceOver says. */
/** A waiting or failed state with no page around it is the screen: it gets the screen's colour, edges and large title. */
function Whole({ children }: { children: ReactNode }) { return useContext(InPage) ? <>{children}</> : <Screen grouped>{children}</Screen>; }
export function Busy({ label = 'Loading', rows = 3, shape = 'lines' }: { label?: string; rows?: number; shape?: 'lines' | 'cards' | 'form' }) {
  useCountBusy();
  return (
    <Whole><View accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityState={{ busy: true }} style={{ paddingVertical: space.sm, gap: 10 }} testID="busy">
      {Array.from({ length: shape === 'lines' ? Math.max(rows, 4) : rows }, (_, i) => shape === 'cards' ? (
        <View key={i} style={[RAISED, { overflow: 'hidden' }]}><Shimmer h={170} r={0} /><View style={{ padding: 14, gap: 10 }}><Shimmer w="56%" h={18} r={9} /><Shimmer w="82%" h={12} /></View></View>
      ) : shape === 'form' ? (
        <View key={i} style={[RAISED, { padding: 16, gap: 12 }]}><Shimmer w="42%" h={18} r={9} /><Shimmer h={46} r={12} /><Shimmer h={46} r={12} /></View>
      ) : (
        <View key={i} style={[RAISED, { padding: 12, flexDirection: 'row', alignItems: 'center', gap: 12 }]}>
          <Shimmer w={56} h={44} r={12} /><View style={{ flex: 1, gap: 9 }}><Shimmer w={i % 2 ? '52%' : '64%'} h={15} r={8} /><Shimmer w={i % 2 ? '78%' : '70%'} h={11} /></View><Shimmer w={44} h={15} r={8} />
        </View>
      ))}
    </View></Whole>
  );
}
/** The picture an empty list shows, by what it is a list of. */
const EMPTY_ICON: Array<[RegExp, IconName]> = [[/passkey/i, 'key'], [/tracker|map|location/i, 'pin'], [/message|chat|conversation/i, 'chat'], [/trip|booking|rental|calendar|pickup|return|visit/i, 'calendar'], [/car|vehicle|listing/i, 'car'],
  [/document|agreement|report|statement|file/i, 'file'], [/pay|invoice|money|refund|payout|deposit|charge/i, 'wallet'], [/request|offer|lead|email/i, 'mail'], [/photo|picture/i, 'camera'], [/alert|notif/i, 'bell'],
  [/reward|gift|credit/i, 'gift'], [/owner|renter|people|person|staff|driver|visitor/i, 'users'], [/found|match|result/i, 'search'], [/claim|damage|toll|ticket/i, 'shield']];
export function Empty({ title, body, action, icon }: { title: string; body?: string; action?: ReactNode; icon?: IconName }) {
  // r50: an empty state arrives once with the kit's fade and rise (Appear; still with Reduce Motion)
  return <Appear><Nothing icon={icon ?? EMPTY_ICON.find(([re]) => re.test(title))?.[1] ?? 'check'} title={title} body={body} action={action} /></Appear>;
}
/** A list that failed to load: the server's sentence and Try again (the offline banner says when there is no connection). */
export function Failed({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Whole><View accessibilityLiveRegion="assertive" style={{ alignItems: 'center', gap: 14, paddingVertical: 36, paddingHorizontal: space.lg }}>
      <IconTile icon="alert" size={56} />
      <Text accessibilityRole="alert" style={[type.body, { color: color.ink, textAlign: 'center', maxWidth: 320 }]}>{kept(message)}</Text>
      <Button label="Try again" variant="dark" onPress={onRetry} style={{ paddingHorizontal: space.xl, marginBottom: 0 }} />
    </View></Whole>
  );
}

/** A step list's head: a thin red bar of how much is done and "2 of 6 done" (Dec 12: "2/6" beside "Step 3 of 6: X" under a
 *  title that already named the step said it three times, with two numbers). One part for every stepped tracker. */
export function StepBar({ done, total, finish = 'All done', testID }: { done: number; total: number; finish?: string; testID?: string }) {
  const complete = total > 0 && done >= total;
  const words = complete ? finish : `${done} of ${total} done`;
  return (
    <View style={{ marginBottom: space.md }} testID={testID} accessible accessibilityLabel={words}>
      <FillBar share={total ? Math.min(1, done / total) : 0} style={s.stepBar} fill={s.stepFill} />
      <Text style={[type.small, { marginTop: space.xs }]}>{words}</Text>
    </View>
  );
}

// color-mix(in srgb, --red-700 75%, black), as the website's ledge
const LEDGE = '#7A090F';
const s = StyleSheet.create({
  segTabs: { padding: 4, borderRadius: radius.pill, overflow: 'hidden', backgroundColor: color.track, alignSelf: 'flex-start', maxWidth: '100%' },
  segTab: { flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: 'center', minHeight: 44, minWidth: 64, paddingHorizontal: 12, borderRadius: radius.pill, borderBottomWidth: 3, borderBottomColor: 'transparent' },
  segTabOn: { backgroundColor: color.black, borderBottomColor: color.red },
  segCount: { minWidth: 20, height: 20, paddingHorizontal: 5, borderRadius: radius.pill, backgroundColor: color.red, alignItems: 'center', justifyContent: 'center' },
  stepBar: { height: 6, borderRadius: 3, backgroundColor: color.track, overflow: 'hidden' },
  stepFill: { height: 6, borderRadius: 3, backgroundColor: color.red },
  hero: { borderRadius: 16, backgroundColor: color.black, padding: space.lg, marginBottom: space.md, overflow: 'hidden' },
  ledge: { shadowColor: LEDGE, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 1, shadowRadius: 0 },
  ledgeDown: { shadowColor: LEDGE, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 1, shadowRadius: 0 },
  screen: { flex: 1, backgroundColor: color.white },
  pad: { padding: space.lg, paddingBottom: space.xxl },
  footer: { padding: space.lg, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line, backgroundColor: color.white },
  done: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, borderRadius: radius.pill, backgroundColor: color.ok },
  buttonSm: { marginBottom: 0 },
  buttonText: { paddingVertical: 0, minHeight: 36, paddingHorizontal: 0, marginBottom: 0, alignSelf: 'flex-start', flexShrink: 1 },
  // a label on two lines keeps off the pill's border (REQ-1323)
  button: { maxWidth: '100%', paddingVertical: 8, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', marginBottom: space.sm },
  input: { ...FIELD_BOX, fontFamily: font.text, fontSize: 16, color: color.ink },
  card: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line, backgroundColor: color.white, padding: space.lg, marginBottom: space.md, ...shadow },
  cardGrouped: { borderWidth: 0, borderRadius: 16, shadowOpacity: 0, elevation: 0 },
  noticeGrouped: { borderLeftWidth: 0, borderWidth: 0, borderRadius: 16, backgroundColor: color.white },
  notice: { borderRadius: 12, flexDirection: 'row', gap: 13.6, padding: space.md, marginBottom: space.md, borderLeftWidth: 4, borderLeftColor: color.black, backgroundColor: color.track },
  noticeWarn: { backgroundColor: color.white, borderWidth: 1.5, borderColor: color.black, borderLeftWidth: 4 },
  mark: { width: 22, height: 22, borderRadius: 11, backgroundColor: color.black, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  markText: { color: color.white, fontFamily: font.displayHeavy, fontSize: 13, lineHeight: 16 },
  chip: CHIP,
  check: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start', minHeight: TOUCH, paddingVertical: space.sm },
  box: { width: 26, height: 26, borderRadius: 7, borderWidth: 2, borderColor: color.muted, alignItems: 'center', justifyContent: 'center' },
  badge: { alignSelf: 'flex-start', maxWidth: '100%', flexShrink: 1, paddingHorizontal: 9, paddingVertical: 3, borderRadius: radius.pill },
});
