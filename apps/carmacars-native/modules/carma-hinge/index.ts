import { requireOptionalNativeModule, type EventSubscription } from 'expo';

/** REQ-853: where a dual-screen or foldable phone's hinge lies, in points from the window's top left (Android only). */
export interface Hinge { fold: boolean; separating?: boolean; vertical?: boolean; occluding?: boolean; halfOpened?: boolean; x?: number; y?: number; width?: number; height?: number }
type Native = { current(): Hinge; addListener(name: 'change', fn: (h: Hinge) => void): EventSubscription };
const native = requireOptionalNativeModule<Native>('CarmaHinge');

/** The hinge now: none on an iPhone, an iPad or a phone without one, or before the window has been measured. */
export const currentHinge = (): Hinge => native?.current() ?? { fold: false };
/** Calls back each time the hinge changes (the phone opened, folded or spanned). */
export function watchHinge(fn: (h: Hinge) => void): () => void {
  if (!native) return () => undefined;
  const sub = native.addListener('change', fn);
  return () => sub.remove();
}
