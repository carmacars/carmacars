// The chat button never sits on a button of the page (REQ-1317: at 375 px it covered "Request to book" on car pages and "Deliver
// it to me" on the home page), and neither does its greeting. It looks at what is under it and moves up to the first free place;
// with no free place it waits out of sight until the page moves.
export const STEP = 24, MOST = 14;

/** The lift in px of the first free place, or null when each one covers something. */
export function firstFree(blocked: (lift: number) => boolean): number | null {
  for (let i = 0; i <= MOST; i++) if (!blocked(i * STEP)) return i * STEP;
  return null;
}

// REQ-1059: no :has() in it: Chrome before 105 and Firefox before 121 refuse the whole selector, and that took the page down
export const CONTROL = 'a, button, input, select, textarea, label, summary, [role="button"], [role="switch"], [role="tab"]';
/** A label is a control only with its own input inside. */
export const isControl = (e: { tagName: string; querySelector(s: string): unknown }): boolean => e.tagName !== 'LABEL' || !!e.querySelector('input');

/** Keep `box` (fixed at the bottom of the screen) clear of the page's controls; returns the stop function. */
export function keepClear(box: HTMLElement): () => void {
  let t = 0;
  const look = () => {
    // REQ-1343: Chrome before 104 and Samsung Internet before 20 have no style.translate (undefined): reading it took the whole page down
    const now = box.getBoundingClientRect(), lifted = -parseFloat((box.style.translate || '').split(' ')[1] ?? '0') || 0;
    const top = now.top + lifted;
    // a whole card that is a link is content, not a button
    const near = [...document.querySelectorAll<HTMLElement>(CONTROL)].filter((e) => isControl(e) && !box.contains(e)).flatMap((e) => [...e.getClientRects()].map((r) => ({ e, r })))
      .filter(({ r }) => r.width > 0 && r.height <= 140 && r.right > now.left && r.left < now.right && r.bottom > 0 && r.top < innerHeight);
    const lift = firstFree((up) => {
      const y = top - up;
      return y < 80 || near.some(({ e, r }) => {
        const x0 = Math.max(r.left, now.left), x1 = Math.min(r.right, now.right), y0 = Math.max(r.top, y), y1 = Math.min(r.bottom, y + now.height);
        // really on screen there: not in a closed menu, not under a bar
        if (x1 - x0 <= 1 || y1 - y0 <= 1) return false;
        const hit = document.elementsFromPoint((x0 + x1) / 2, (y0 + y1) / 2).find((h) => !box.contains(h));
        return !!hit && e.contains(hit);
      });
    });
    box.style.translate = lift ? `0 ${-lift}px` : '';
    box.style.visibility = lift === null ? 'hidden' : '';
  };
  const soon = () => { clearTimeout(t); t = window.setTimeout(look, 90); };
  look();
  // bars slide in and parts of the page load late: look again once a second too
  const again = window.setInterval(() => { if (document.visibilityState === 'visible') look(); }, 1000);
  addEventListener('scroll', soon, { passive: true }); addEventListener('resize', soon);
  // a bar has slid in, or a photo has moved the page
  document.addEventListener('transitionend', soon, true); document.addEventListener('load', soon, true);
  return () => { document.removeEventListener('transitionend', soon, true); document.removeEventListener('load', soon, true); clearTimeout(t); clearInterval(again); removeEventListener('scroll', soon); removeEventListener('resize', soon); box.style.translate = ''; box.style.visibility = ''; };
}
