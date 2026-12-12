// The hero's cross-fade (release 28, B5; r48 O: components/SlotCars.tsx): 6 seconds a car, a 1-second fade. Pure, for the unit test.
export const STEP = 6, FADE = 1;

export function heroKeyframes(n: number): string {
  if (n < 2) return '';
  const cycle = n * STEP;
  const pct = (s: number) => `${((s / cycle) * 100).toFixed(3)}%`;
  return `@keyframes hero-slides-${n}{0%{opacity:0}${pct(FADE)}{opacity:1}${pct(STEP)}{opacity:1}${pct(STEP + FADE)}{opacity:0}100%{opacity:0}}`;
}

/** REQ-1017: each car arrives from the side it drives toward the other way (--dir: -1 = nose left), holds, and drives off
 *  nose first while the next arrives behind it. Same timing as heroKeyframes; pure CSS. */
export function driveKeyframes(n: number): string {
  if (n < 2) return '';
  const cycle = n * STEP;
  const pct = (s: number) => `${((s / cycle) * 100).toFixed(3)}%`;
  const end = ((STEP + FADE) / cycle) * 100;
  const from = 'translate3d(calc(var(--dir,-1) * -150%),0,0)', to = 'translate3d(calc(var(--dir,-1) * 150%),0,0)';
  return `@keyframes reel-drive-${n}{0%{opacity:1;transform:${from};animation-timing-function:cubic-bezier(0.2,0.7,0.2,1)}${pct(FADE)}{opacity:1;transform:none}${pct(STEP)}{opacity:1;transform:none;animation-timing-function:cubic-bezier(0.6,0,0.9,0.5)}${pct(STEP + FADE)}{opacity:1;transform:${to}}${(end + 0.001).toFixed(3)}%,100%{opacity:0;transform:${from}}}`;
}
