// The hero's cross-fade (release 28, B5; r48 O: components/SlotCars.tsx): 6 seconds a car. The car that arrives fades in over
// the one that leaves, which stays solid until it is covered and only then goes (Dec 25, REQ-1343: with both half faded, the
// photo behind showed through the cars and read as a glitch). Pure, for the unit test.
export const STEP = 6, FADE = 0.6;

export function heroKeyframes(n: number): string {
  if (n < 2) return '';
  const cycle = n * STEP;
  const pct = (s: number) => `${((s / cycle) * 100).toFixed(3)}%`;
  return `@keyframes hero-slides-${n}{0%{opacity:0}${pct(FADE)}{opacity:1}${pct(STEP + FADE)}{opacity:1}${pct(STEP + 2 * FADE)}{opacity:0}100%{opacity:0}}`;
}
