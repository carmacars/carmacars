// REQ-979 (Abbas Dec 11: "Photos should cycle back to the beginning once you swipe on the last photo"): the one rule every
// photo carousel on the website shares. After the last photo comes the first, before the first comes the last, for the swipe,
// the arrow keys and the buttons. The phone app has the same rule in apps/carmacars-native/src/ui/loopPaging.ts.

/** The photo after a step of +1 or -1, round the ends. */
export function wrapIndex(i: number, n: number): number {
  return n <= 0 ? 0 : ((i % n) + n) % n;
}

const SWIPE_PX = 40;
/** Which photo a finished swipe should land on when it was pushed past an end of a scroll-snap track (the browser cannot
 *  go there itself): the first after a swipe left at the last photo, the last after a swipe right at the first; else null. */
export function loopTarget(dx: number, scrollLeft: number, clientWidth: number, scrollWidth: number, n: number): number | null {
  if (n < 2 || Math.abs(dx) < SWIPE_PX) return null;
  if (dx < 0 && scrollLeft >= scrollWidth - clientWidth - 2) return 0;
  if (dx > 0 && scrollLeft <= 2) return n - 1;
  return null;
}

/** Listen for swipes on a track; `go` is told the photo to show. Returns the cleanup. */
export function loopOnSwipe(track: HTMLElement, count: () => number, go: (i: number) => void): () => void {
  let x0 = 0, left0 = 0, on = false;
  const start = (e: TouchEvent) => { const t = e.touches[0]; if (!t) return; on = true; x0 = t.clientX; left0 = track.scrollLeft; };
  const end = (e: TouchEvent) => {
    if (!on) return; on = false;
    const t = e.changedTouches[0]; if (!t) return;
    // the swipe began at an end and the track did not move: it was pushed against the end
    if (Math.abs(track.scrollLeft - left0) > 2) return;
    const i = loopTarget(t.clientX - x0, track.scrollLeft, track.clientWidth, track.scrollWidth, count());
    if (i !== null) go(i);
  };
  track.addEventListener('touchstart', start, { passive: true });
  track.addEventListener('touchend', end, { passive: true });
  return () => { track.removeEventListener('touchstart', start); track.removeEventListener('touchend', end); };
}
