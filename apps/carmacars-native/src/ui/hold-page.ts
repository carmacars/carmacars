// REQ-1428: keeps the page still while a finger draws. On an iPhone a view inside a scroll view cannot refuse the page's own
// scroll (React Native asks only the views around the scroll view, RCTScrollViewComponentView.mm), so a stroke up or down moved
// the page and was cut off. Every scroll view around the view is switched off from the first touch until the finger lifts.
interface Node { parentElement?: Node | null; nodeName?: string; setNativeProps?: (p: object) => void }
export function holdPage(view: unknown): () => void {
  const held: Node[] = [];
  for (let n = (view as Node | null)?.parentElement; n; n = n.parentElement) if (/ScrollView$/.test(n.nodeName ?? '') && n.setNativeProps) { n.setNativeProps({ scrollEnabled: false }); held.push(n); }
  return () => { for (const n of held.splice(0)) n.setNativeProps?.({ scrollEnabled: true }); };
}
/** nativeID of every view that takes a sideways drag itself: the iPhone's swipe back does not start there (DRAG in plugins/with-carmacars.js). */
export const OWN_DRAG = 'own-drag';
