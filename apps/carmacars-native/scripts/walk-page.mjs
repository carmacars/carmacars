// What the walkthrough plan of the app (walk-plan.mjs) and the film of the website (web-video.mjs) both need to know about a
// page: its buttons, its state, the presses that are never made and the words that mean something went wrong.
export const NEVER = /\b(sign out|log out|delete|remove|cancel booking|back to admin|call|text|email|directions|share|print|download|open pdf|lock|view as|preview as|start shift|clock in|clock out|cookies)\b/i;
export const CLOSE = /^(close( .*)?|(end|exit) (the )?(guide|tour)|cancel|done|dismiss|not now|hide|got it|back)$/i;

/** the buttons of the screen in front, in page order; links are opened by their address instead */
export const controls = (page) => page.evaluate(() => { for (const e of document.querySelectorAll('[data-walk]')) e.removeAttribute('data-walk'); return [...document.querySelectorAll('[role=button],button,[role=switch],[role=tab],[role=radio],[role=checkbox]')].filter((e) => {
  const r = e.getBoundingClientRect(); if (!(r.width > 0 && r.height > 0) || r.left < 0 || r.left >= innerWidth || e.closest('a[href]') || !e.checkVisibility()) return false;
  for (let x = e; x; x = x.parentElement) if (x.getAttribute('aria-hidden') === 'true' || getComputedStyle(x).pointerEvents === 'none') return false;
  e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
  return !!hit && (e === hit || e.contains(hit) || hit.contains(e));
}).map((e, i) => ({ at: (e.setAttribute('data-walk', String(i)), i), label: (e.getAttribute('aria-label') || e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 80), id: e.getAttribute('data-testid'), on: ['aria-selected', 'aria-checked', 'aria-pressed'].some((k) => e.getAttribute(k) === 'true') && e.getAttribute('role') !== 'switch', off: e.getAttribute('aria-disabled') === 'true', dialog: !!e.closest('[role=dialog],[aria-modal=true]') })).filter((c) => c.label && !c.off); });
export const state = (page) => page.evaluate(() => ({ url: location.pathname + location.search, dialogs: document.querySelectorAll('[role=dialog],[aria-modal=true]').length, text: document.body.innerText, look: [...document.querySelectorAll('[aria-selected],[aria-checked],[aria-expanded]')].map((e) => ['aria-selected', 'aria-checked', 'aria-expanded'].map((k) => e.getAttribute(k)).join()).join(';') }));
export const wrong = /something went wrong|try again in a|page could not|not found|undefined|\bNaN\b|\[object/i;
