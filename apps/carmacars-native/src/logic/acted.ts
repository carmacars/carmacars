// REQ-1427: whether the last thing a button did worked, so the button can say so itself ("Saved" with a tick, the website's
// success morph, src/portable/motion/interact.ts). useAct writes it; the kit's Button reads it when it stops working.
let at = 0;
export const worked = () => { at = Date.now(); };
export const failed = () => { at = 0; };
export const justWorked = () => at > 0 && Date.now() - at < 400;
