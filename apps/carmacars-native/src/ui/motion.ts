import { useSyncExternalStore } from 'react';
import { AccessibilityInfo } from 'react-native';

// One listener for the whole app: every button of a screen asks (touch/index.tsx), and asking the phone for each was slow.
let reduce = false; let listens = false;
const hear = new Set<() => void>();
const set = (v: boolean) => { if (v !== reduce) { reduce = v; hear.forEach((f) => f()); } };
const listen = (f: () => void) => {
  if (!listens) { listens = true; void AccessibilityInfo.isReduceMotionEnabled().then(set, () => undefined); AccessibilityInfo.addEventListener('reduceMotionChanged', set); }
  hear.add(f);
  return () => { hear.delete(f); };
};
/** True when the phone asks for reduced motion (Settings > Accessibility). */
export const useReducedMotion = (): boolean => useSyncExternalStore(listen, () => reduce, () => reduce);
