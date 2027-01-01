// The chat button never sits on a button of the page (REQ-1317: at 375 px it covered "Request to book" on car pages and "Deliver
// it to me" on the home page), and neither does its greeting. It looks at what is under it and moves up to the first free place;
// with no free place it waits out of sight until the page moves (the Cookies button stays: see `also`).
export const STEP = 24, MOST = 14;

/** The lift in px of the first free place, or null when each one covers something. */
export function firstFree(blocked: (lift: number) => boolean): number | null {
  for (let i = 0; i <= MOST; i++) if (!blocked(i * STEP)) return i * STEP;
  return null;
}

const CONTROL = 'a, button, input, select, textarea, label, summary, [role="button"], [role="switch"], [role="tab"]';

// REQ-1501: the greeting is taller than the gaps of the car list and /faq, and hid the chat button with it. With no room it is shown small
// (Reply is the button), then only the button with a 1 on it. chat.css draws the two by data-fit.
const FITS = ['', 'small', 'button'];

/** Keep `box` (fixed at the bottom of the screen) clear of the page's controls, and where there is room of what `also` selects (titles); returns the stop function. */
export function keepClear(box: HTMLElement, also = ''): () => void {
  let t = 0;
  const place = () => {
    // REQ-1343: Chrome before 104 and Samsung Internet before 20 have no style.translate (undefined): reading it took the whole page down
    const now = box.getBoundingClientRect(), lifted = -parseFloat((box.style.translate || '').split(' ')[1] ?? '0') || 0;
    const top = now.top + lifted;
    // a whole card that is a link is content, not a button; a label counts when it holds its input (REQ-1343: Chrome before 105 and
    // Firefox before 121 refuse `:has()` in a selector, and the error took the chat button away)
    const control = (e: HTMLElement) => e.matches(CONTROL) && (e.tagName !== 'LABEL' || !!e.querySelector('input'));
    const near = [...document.querySelectorAll<HTMLElement>(CONTROL + also)].filter((e) => !box.contains(e) && (!!also || control(e))).flatMap((e) => [...e.getClientRects()].map((r) => ({ e, r, title: !control(e) })))
      .filter(({ r }) => r.width > 0 && r.height <= 140 && r.right > now.left && r.left < now.right && r.bottom > 0 && r.top < innerHeight);
    const covers = (titles: boolean) => (up: number) => {
      const y = top - up;
      return y < 80 || near.some(({ e, r, title }) => {
        if (title && !titles) return false;
        const x0 = Math.max(r.left, now.left), x1 = Math.min(r.right, now.right), y0 = Math.max(r.top, y), y1 = Math.min(r.bottom, y + now.height);
        // really on screen there: not in a closed menu, not under a bar
        if (x1 - x0 <= 1 || y1 - y0 <= 1) return false;
        const hit = document.elementsFromPoint((x0 + x1) / 2, (y0 + y1) / 2).find((h) => !box.contains(h));
        return !!hit && e.contains(hit);
      });
    };
    // /faq is one list of links and titles, so no place is clear: the Cookies button then goes over a title, or stays at the bottom.
    // It is the only way to answer the cookie question, so it is never out of sight; the page scrolls out from under it
    return firstFree(covers(true)) ?? (also ? firstFree(covers(false)) ?? 0 : null);
  };
  const look = () => {
    let lift: number | null = null;
    // under a finger or the keyboard it never grows back, and gets smaller only when it would be out of sight
    const fits = !box.querySelector('.ccw-bubble') ? [''] : FITS.slice(box.contains(document.activeElement) ? FITS.indexOf(box.dataset.fit ?? '') : 0);
    for (const f of fits) { box.dataset.fit = f; lift = place(); if (lift !== null) break; }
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
  return () => { document.removeEventListener('transitionend', soon, true); document.removeEventListener('load', soon, true); clearTimeout(t); clearInterval(again); removeEventListener('scroll', soon); removeEventListener('resize', soon); box.style.translate = ''; box.style.visibility = ''; delete box.dataset.fit; };
}
