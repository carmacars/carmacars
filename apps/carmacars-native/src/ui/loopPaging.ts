import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

// REQ-979 (Abbas Dec 11: "Photos should cycle back to the beginning once you swipe on the last photo"): the one rule every
// photo carousel in the app shares, the same as the website's (web/src/lib/carousel-loop.ts). A swipe pushed past the last
// photo goes to the first, past the first to the last. Use as onScrollEndDrag on a horizontal paging FlatList.
type Jump = (index: number) => void;

/** The photo a finished drag should land on, or null: past the last, 0; past the first, the last. */
export function loopTarget(e: NativeScrollEvent, count: number): number | null {
  if (count < 2) return null;
  const x = e.contentOffset.x, page = e.layoutMeasurement.width, max = e.contentSize.width - page;
  // iOS rubber-bands beyond the end (offset past it); Android stops at it, so a fast flick (velocity) counts too
  const v = e.velocity?.x ?? 0;
  if (x >= max - 1 && (x > max + 24 || v > 0.3)) return 0;
  if (x <= 1 && (x < -24 || v < -0.3)) return count - 1;
  return null;
}

export function onLoopDrag(count: number, jump: Jump) {
  return (ev: NativeSyntheticEvent<NativeScrollEvent>) => { const i = loopTarget(ev.nativeEvent, count); if (i !== null) jump(i); };
}
