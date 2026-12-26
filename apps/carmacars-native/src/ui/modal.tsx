import { createContext, useContext, useEffect, useRef, type ComponentProps, type MutableRefObject, type ReactNode, type Ref } from 'react';
import { Modal as NativeModal, Platform, ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import { IsFocusedContext } from 'expo-router/build/react-navigation/core/useIsFocused';
import { useApp } from '@/app-state';
import { color } from '@/theme';
import { SafeAreaInsetsContext, SafeAreaProvider, useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';
import { railOf } from '@/logic/rail';
import { RailCtx, useRail } from '@/ui/layout';
import { BigTitleCtx, HeadOff, InPage } from '@/ui/head';

// REQ-1323 (the owner, Dec 24: "when reading through a message in the app, it seems to like close out the thing when you scroll
// down rather than just let you scroll up through the message ... It like forces you to refresh instead of letting you scroll
// down"). A page's pull to refresh listens to every touch inside it, also those of a conversation, a list in a box or a
// sheet opened from it (React sends a sheet's touches through the page that opened it). The page only knew its own place, so
// a drag down in there refreshed the page, which put the conversation or the sheet away. Whatever scrolls or covers inside
// a page now says so here, and the page leaves that touch alone.
export type Hold = { /** things that cover the page or own its scrolling */ open: number; /** this touch began in a box that is scrolled down */ touch: boolean };
export const PullHold = createContext<MutableRefObject<Hold> | null>(null);

/** While `on`, the page around this part has no pull to refresh. */
export function usePullHold(on: boolean) {
  const hold = useContext(PullHold);
  useEffect(() => {
    if (!on || !hold) return;
    const h = hold.current; h.open += 1;
    return () => { h.open -= 1; };
  }, [on, hold]);
}

const TURNS: ComponentProps<typeof NativeModal>['supportedOrientations'] = ['portrait', 'portrait-upside-down', 'landscape'];
/** Every sheet and dialog of the app: React Native's Modal, with the page behind it held still (check-app.mjs asks for it). */
export function Modal(p: ComponentProps<typeof NativeModal>) {
  // a dialog lies over the whole phone: an alert that opened another page showed nothing, and the lock stood under it. It
  // waits while its page is covered or the app is locked
  const here = useContext(IsFocusedContext) !== false; const { locked, preview } = useApp();
  const shut = locked && !(preview?.kind === 'public' && preview.locked); // looking at cars while locked is not behind the lock
  const visible = p.visible !== false && here && !shut;
  usePullHold(visible);
  // the phone places a page sheet beside the iPhone Duo's side strip by itself
  const whole = Platform.OS === 'web' || p.presentationStyle !== 'pageSheet';
  // React Native's own word for an iPhone dialog is upright only: opened with the phone sideways it turned the app back, and
  // one that opened as the phone turned left the screen half drawn and deaf to touches
  return <NativeModal supportedOrientations={TURNS} {...p} visible={visible}><PullHold.Provider value={null}><InPage.Provider value={true}><HeadOff.Provider value={true}><BigTitleCtx.Provider value={null}>{whole ? <Beside clear={!!p.transparent}>{p.children}</Beside> : <View style={{ flex: 1 }} pointerEvents="box-none">{p.children}</View>}</BigTitleCtx.Provider></HeadOff.Provider></InPage.Provider></PullHold.Provider></NativeModal>;
}
/** The iPhone Duo's side strip stays free over the whole screen too. The edges are asked for in the dialog itself: the page
 *  under it is off the screen, so it does not hear that the phone was folded or opened (Dec 25: a conversation open while
 *  the phone was folded lay under the clock). */
function Beside({ clear, children }: { clear: boolean; children: ReactNode }) {
  const rail = useRail(); const i = useSafeAreaInsets(); const f = useSafeAreaFrame();
  const strip = rail ? { [rail.side]: rail.width } : null;
  const start = useRef({ insets: { ...i, ...strip }, frame: { ...f, width: f.width + (rail?.width ?? 0) } }).current;
  const inner = <Edges clear={clear}>{children}</Edges>;
  // no other phone changes its edges under an open dialog
  const duo = useRef(Platform.OS === 'ios' && !!rail).current;
  return duo ? <SafeAreaProvider initialMetrics={start} style={{ flex: 1 }} pointerEvents="box-none">{inner}</SafeAreaProvider>
    : <SafeAreaInsetsContext.Provider value={{ ...i, ...strip }}>{inner}</SafeAreaInsetsContext.Provider>;
}
function Edges({ clear, children }: { clear: boolean; children: ReactNode }) {
  const i = useSafeAreaInsets();
  const rail = Platform.OS === 'android' ? null : railOf(i);
  const beside = rail ? { [rail.side === 'left' ? 'paddingLeft' : 'paddingRight']: rail.width, ...(clear ? null : { backgroundColor: color.black }) } : null;
  return <SafeAreaInsetsContext.Provider value={rail ? { ...i, [rail.side]: 0 } : i}><RailCtx.Provider value={rail}><View style={[{ flex: 1 }, beside]} pointerEvents="box-none">{children}</View></RailCtx.Provider></SafeAreaInsetsContext.Provider>;
}

/** A list that scrolls in a box inside a page: the page pulls down only when this list is at its own top. */
export function InnerScroll({ ref, onScroll, ...p }: ComponentProps<typeof ScrollView> & { ref?: Ref<ScrollViewInstance> }) {
  const hold = useContext(PullHold);
  const y = useRef(0);
  return <ScrollView automaticallyAdjustKeyboardInsets={false} nestedScrollEnabled scrollEventThrottle={16} {...p} ref={ref}
    onScroll={(e) => { y.current = e.nativeEvent.contentOffset.y; onScroll?.(e); }}
    onTouchStart={(e) => { if (hold && y.current > 0) hold.current.touch = true; p.onTouchStart?.(e); }} />;
}

/** A conversation keeps to its newest message only while the reader is there: someone reading back up is never thrown to the
 *  end by a new message or a reload. `now()` goes to the end for one's own message. */
export function useNewest(toEnd: () => void) {
  const near = useRef(true);
  return useRef({
    now: () => { near.current = true; toEnd(); },
    onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => { const n = e.nativeEvent; near.current = n.contentOffset.y + n.layoutMeasurement.height >= n.contentSize.height - 80; },
    onContentSizeChange: () => { if (near.current) toEnd(); }
  }).current;
}
