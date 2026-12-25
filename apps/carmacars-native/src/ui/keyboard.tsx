import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Keyboard, Platform, TextInput, useWindowDimensions, View, type KeyboardEvent, type ViewProps } from 'react-native';
import { InKeyboard } from '@/ui/keyboard-scroll';
import { notes } from '@/ui/problem';
import { REAL_PHONE } from '@/native';

type Kb = { /** its upper edge in the window */ y: number; ms: number };
// an iPhone Duo that is opened says a keyboard comes, at the height of its folded screen, when there is none: only a keyboard
// for a field somebody types in counts
const typing = () => TextInput.State.currentlyFocusedInput() != null;
/** The keyboard somebody types on, or null. The phone may say it before the app knows which field it is for, so a keyboard
 *  that seems to be for nothing is asked about again (Dec 25: it lay over the box of every chat). */
function useKeyboard(): Kb | null {
  const [kb, setKb] = useState<Kb | null>(() => { const m = Platform.OS === 'ios' && typing() ? Keyboard.metrics() : null; return m ? { y: m.screenY, ms: 0 } : null; });
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    let later: Array<ReturnType<typeof setTimeout>> = [];
    const stop = () => { later.forEach(clearTimeout); later = []; };
    const show = (name: string) => (e: KeyboardEvent) => {
      const next = { y: e.endCoordinates.screenY, ms: e.duration }; const look = () => { if (typing()) setKb((o) => (o && o.y === next.y ? o : next)); else setKb(null); };
      if (!REAL_PHONE) notes.push(`${name} at ${Math.round(next.y)}, a field ${typing()}`);
      stop(); look(); later = [100, 400, 1200].map((t) => setTimeout(look, t));
    };
    const hide = () => { stop(); if (!REAL_PHONE) notes.push('keyboard away'); setKb((o) => (o ? null : o)); };
    const subs = [Keyboard.addListener('keyboardWillShow', show('will show')), Keyboard.addListener('keyboardDidShow', show('did show')), Keyboard.addListener('keyboardWillHide', hide), Keyboard.addListener('keyboardDidHide', hide)];
    return () => { stop(); subs.forEach((x) => x.remove()); };
  }, []);
  return kb;
}

/** Keeps its content above the keyboard, while there is one: for a part that reaches down to the screen's lower edge.
 *  REQ-1323: React Native's own counts from the part's place in its parent, so what stands under a strip or in a sheet came
 *  up short, and on an opened iPhone Duo a chat's box stood in the middle of the screen with no keyboard under it.
 *  `low` is the home bar's room its content keeps at its foot: under a keyboard there is no home bar. */
export function KeyboardAvoidingView({ style, low = 0, behavior, children, ...rest }: ViewProps & { behavior?: 'padding'; low?: number }) {
  const kb = useKeyboard(); const { height } = useWindowDimensions();
  // a window that is lower than the screen (a page sheet) still ends where the screen ends
  const over = kb ? Math.max(0, height - kb.y - low) : 0;
  const room = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.timing(room, { toValue: over, duration: kb ? Math.min(kb.ms || 250, 400) : 200, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start(); }, [over]); // eslint-disable-line react-hooks/exhaustive-deps
  if (behavior !== 'padding') return <View {...rest} style={style}>{children}</View>;
  return <View {...rest} style={style}><InKeyboard.Provider value={kb}>{children}</InKeyboard.Provider><Animated.View style={{ height: room }} /></View>;
}
