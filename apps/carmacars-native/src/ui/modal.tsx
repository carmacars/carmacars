import { createContext, useContext, useEffect, useRef, type ComponentProps, type MutableRefObject, type Ref } from 'react';
import { Modal as NativeModal, Platform, ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import { color } from '@/theme';
import { useRail } from '@/ui/layout';
import { BigTitleCtx, HeadOff, InPage } from '@/ui/head';

// REQ-1323 (Abbas, Dec 24: "when reading through a message in the app, it seems to like close out the thing when you scroll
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

/** Every sheet and dialog of the app: React Native's Modal, with the page behind it held still (check-app.mjs asks for it). */
export function Modal(p: ComponentProps<typeof NativeModal>) {
  usePullHold(p.visible !== false);
  // the iPhone Duo's side strip stays free here too; the phone places a page sheet beside it by itself
  const rail = useRail();
  const beside = rail && (Platform.OS === 'web' || p.presentationStyle !== 'pageSheet') ? { [rail.side === 'left' ? 'paddingLeft' : 'paddingRight']: rail.width, ...(p.transparent ? null : { backgroundColor: color.black }) } : null;
  return <NativeModal {...p}><PullHold.Provider value={null}><InPage.Provider value={true}><HeadOff.Provider value={true}><BigTitleCtx.Provider value={null}><View style={[{ flex: 1 }, beside]} pointerEvents="box-none">{p.children}</View></BigTitleCtx.Provider></HeadOff.Provider></InPage.Provider></PullHold.Provider></NativeModal>;
}

/** A list that scrolls in a box inside a page: the page pulls down only when this list is at its own top. */
export function InnerScroll({ ref, onScroll, ...p }: ComponentProps<typeof ScrollView> & { ref?: Ref<ScrollViewInstance> }) {
  const hold = useContext(PullHold);
  const y = useRef(0);
  return <ScrollView nestedScrollEnabled scrollEventThrottle={16} {...p} ref={ref}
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
