import { createContext, useCallback, useContext, type ComponentRef } from 'react';
import type { View } from 'react-native';

type Part = ComponentRef<typeof View>;

// REQ-864 (BR-478): the parts of a page a link can jump to, as the site's #id links do ("Send the offer" on a request goes
// to ?tab=review#rv-send). PullActions keeps the list and scrolls to one; a part registers itself with useAnchor.
// `slide` brings a part of a sideways strip into view first (a day of the week of shifts).
export type Anchors = { set(id: string, v: Part | null, slide?: () => void): void };
export const AnchorCtx = createContext<Anchors | null>(null);

/** The ref for a part of the page that a #id link scrolls to. */
export function useAnchor(id: string): (v: Part | null) => void {
  const a = useContext(AnchorCtx);
  return useCallback((v: Part | null) => a?.set(id, v), [a, id]);
}
