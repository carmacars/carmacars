// REQ-1323 (the owner, Dec 24: "Make sure that every single app is working for iPhone Duo"): the iPhone Duo keeps its clock,
// signal and camera in a strip down one side of the screen, folded and open. The app makes that strip its own black bar,
// with the tabs in it, as Apple's own apps do, and the page has the rest.
export type Rail = { side: 'left' | 'right'; width: number };
type Insets = { top: number; right: number; bottom: number; left: number };

/** The strip, when the phone keeps one side free and not the other. A phone on its side keeps both sides free: no strip. */
export const railOf = (i: Insets): Rail | null =>
  i.right >= 60 && i.left < 30 ? { side: 'right', width: i.right } : i.left >= 60 && i.right < 30 ? { side: 'left', width: i.left } : null;
