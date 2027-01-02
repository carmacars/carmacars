// REQ-1427: whether the last thing a button did worked, so the button can say so itself ("Saved" with a tick, the website's
// success morph, src/portable/motion/interact.ts). useAct writes it; the kit's Button reads it when it stops working.
let at = 0;
export const worked = () => { at = Date.now(); };
export const failed = () => { at = 0; };
export const justWorked = () => at > 0 && Date.now() - at < 400;
/** Money: a declined card or a text that was not sent comes back as an answer that is ok, with the refusal inside it. A
 *  payment that only starts (a card form or a page to open comes back) is not "Paid" yet. */
export const wentThrough = (r: { ok: boolean; data?: unknown }) => {
  const d = r.ok && r.data && typeof r.data === 'object' ? (r.data as { ok?: boolean; sent?: { ok?: boolean } | null; clientSecret?: unknown; url?: unknown }) : null;
  return r.ok && d?.ok !== false && d?.sent?.ok !== false && !d?.clientSecret && !d?.url;
};
