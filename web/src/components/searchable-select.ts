// REQ-1450 (the owner, Dec 26: "the drop-down lists, which I've told you several times now to make very searchable"): the one
// searchable drop-down of the website and every portal. It takes over every <select> on every page, so none is written
// differently and a new one is searchable without doing anything. The select itself stays: its value, name, required check,
// onChange and the tests that pick by value all work as before. A tap or a key opens this list over it; choosing sets the
// select and fires the same input and change events the browser would.
import { SEARCH_OVER, searchHit } from '../lib/search-words.ts';

export function takesOver(el: EventTarget | null): el is HTMLSelectElement {
  return el instanceof HTMLSelectElement && !el.multiple && el.size <= 1 && !el.disabled && el.options.length > SEARCH_OVER;
}

// the drop-down a finger on this spot opens: the box, or the name above it. An iPhone tap on the name opens Apple's own
// picker through the label (seen on List your car, Dec 26), so the name is taken too.
export function listFor(el: EventTarget | null): HTMLSelectElement | null {
  if (takesOver(el)) return el;
  if (!(el instanceof Element) || el.closest('a,button,input,select,textarea')) return null;
  const named = el.closest('label')?.control ?? null;
  return takesOver(named) ? named : null;
}

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) => {
  const e = document.createElement(tag); e.className = className; if (text !== undefined) e.textContent = text; return e;
};
const titleOf = (s: HTMLSelectElement) => (s.getAttribute('aria-label') || s.labels?.[0]?.querySelector('.label')?.textContent
  || [...(s.labels?.[0]?.childNodes ?? [])].filter((n) => !(n instanceof Element && n.matches('select'))).map((n) => n.textContent).join('') || 'Choose').trim();

// closes the list that is open; null when none is
let shutOpen: (() => void) | null = null; let openBox: HTMLDialogElement | null = null;

export function openList(select: HTMLSelectElement, typed = '') {
  if (typeof HTMLDialogElement === 'undefined' || !HTMLDialogElement.prototype.showModal) return;
  // a list whose page or dialog went away under it sends no close event: put it away, or no other list would open
  if (openBox?.isConnected && openBox.open && openBox.getClientRects().length) return;
  shutOpen?.();
  const title = titleOf(select);
  const box = h('dialog', 'ssel'); box.setAttribute('aria-label', title); box.dataset.testid = 'ssel'; box.tabIndex = -1;
  const head = h('div', 'ssel__head');
  const shut = h('button', 'ssel__x', 'Close'); shut.type = 'button';
  head.append(h('strong', 'ssel__title', title), shut);
  const q = h('input', 'input ssel__q'); q.type = 'search'; q.placeholder = 'Type to search'; q.autocomplete = 'off'; q.value = typed; q.enterKeyHint = 'done';
  q.setAttribute('aria-label', `Search ${title}`); q.setAttribute('role', 'combobox'); q.setAttribute('aria-expanded', 'true'); q.setAttribute('aria-controls', 'ssel-list'); q.dataset.testid = 'ssel-search';
  const list = h('ul', 'ssel__list'); list.id = 'ssel-list'; list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', title);
  const none = h('p', 'ssel__none'); none.setAttribute('role', 'status');
  box.append(head, q, list, none);

  let rows: Array<{ li: HTMLLIElement; option: HTMLOptionElement }> = []; let at = 0;
  const mark = (i: number) => {
    rows[at]?.li.classList.remove('is-at'); at = Math.max(0, Math.min(i, rows.length - 1));
    const li = rows[at]?.li;
    if (li) { li.classList.add('is-at'); q.setAttribute('aria-activedescendant', li.id); li.scrollIntoView({ block: 'nearest' }); } else q.removeAttribute('aria-activedescendant');
  };
  const draw = () => {
    list.textContent = ''; rows = []; let group = '';
    for (const option of select.options) {
      if (option.hidden) continue;
      const g = option.parentElement instanceof HTMLOptGroupElement ? option.parentElement.label : '';
      // data-find: words a choice is found by besides the ones shown (a car's plate and owner)
      if (!searchHit(`${g} ${option.text} ${option.dataset.find ?? ''}`, q.value)) continue;
      if (g && g !== group) { const li = h('li', 'ssel__group', g); li.setAttribute('role', 'presentation'); list.append(li); }
      group = g;
      const li = h('li', 'ssel__opt', option.text); li.id = `ssel-o${option.index}`; li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', String(option.index === select.selectedIndex));
      const off = option.disabled || (option.parentElement as HTMLOptGroupElement | null)?.disabled === true;
      if (off) li.setAttribute('aria-disabled', 'true'); else { li.addEventListener('click', () => choose(option)); rows.push({ li, option }); }
      list.append(li);
    }
    none.textContent = list.childElementCount ? '' : `Nothing matches "${q.value}".`;
    at = 0; mark(q.value ? 0 : Math.max(0, rows.findIndex((r) => r.option.index === select.selectedIndex)));
  };

  const vv = window.visualViewport;
  const place = () => {
    const narrow = window.innerWidth < 640; const r = select.getBoundingClientRect(); const tall = vv?.height ?? window.innerHeight;
    if (narrow || !r.width) { box.classList.add('ssel--sheet'); box.style.cssText = `top:${(vv?.offsetTop ?? 0) + 8}px;max-height:${tall - 16}px`; return; }
    const w = Math.min(Math.max(r.width, 300), window.innerWidth - 16);
    const below = tall - r.bottom - 8; const above = r.top - 8; const up = below < 260 && above > below;
    box.classList.remove('ssel--sheet');
    box.style.cssText = `width:${w}px;left:${Math.max(8, Math.min(r.left, window.innerWidth - w - 8))}px;max-height:${Math.min(420, Math.max(220, up ? above : below))}px;`
      + (up ? `bottom:${window.innerHeight - r.top + 4}px;top:auto` : `top:${r.bottom + 4}px`);
  };
  // the dialog the select stands in, if any: closed under the list, the list goes too (left there it would hold the page)
  const host = select.closest('dialog');
  const done = () => {
    if (openBox !== box) return;
    openBox = null; shutOpen = null; host?.removeEventListener('close', done); vv?.removeEventListener('resize', place); if (box.open) box.close(); box.remove();
    if (select.isConnected) select.focus({ preventScroll: true });
  };
  function choose(option: HTMLOptionElement) {
    const changed = select.selectedIndex !== option.index;
    done();
    if (!changed || !select.isConnected) return;
    select.selectedIndex = option.index;
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }

  q.addEventListener('input', draw);
  shut.addEventListener('click', done);
  box.addEventListener('close', done);
  // a click on the dimmed page around the list closes it (the event's target is then the dialog itself)
  box.addEventListener('click', (e) => { if (e.target !== box) return; const b = box.getBoundingClientRect(); if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) done(); });
  box.addEventListener('keydown', (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
    if (step) { e.preventDefault(); mark(at + step); } else if (e.key === 'Enter' && e.target !== shut) { e.preventDefault(); const r = rows[at]; if (r) choose(r.option); }
    else if (e.key === 'Escape') { e.preventDefault(); done(); }
  });
  // what happens in the list stays in it: a menu or drawer that closes on a press outside, or on Escape, must not see these
  for (const t of ['click', 'mousedown', 'pointerdown', 'touchstart', 'touchend', 'keydown']) box.addEventListener(t, (e) => e.stopPropagation());

  (host ?? document.body).append(box); openBox = box; shutOpen = done; host?.addEventListener('close', done);
  place(); box.showModal(); draw(); vv?.addEventListener('resize', place);
  // a phone keeps the whole list in view until the search box is tapped; with a keyboard and mouse you can type at once
  if (typed || window.matchMedia('(pointer: fine)').matches) q.focus(); else box.focus();
}

/** Listens for the whole page; returns the undo. */
export function installSearchableSelects(): () => void {
  let from: { x: number; y: number } | null = null; let pressed: EventTarget | null = null;
  const stop = (e: Event, select: HTMLSelectElement, typed?: string) => { e.preventDefault(); openList(select, typed); };
  // the press only stops the browser's own popup. The list opens on the click: opened on the press, the release lands outside
  // the select, and a dialog around it that closes on a click beside itself would close.
  const down = (e: MouseEvent) => { pressed = null; if (e.button === 0 && takesOver(e.target)) { e.preventDefault(); e.target.focus(); pressed = e.target; } };
  const click = (e: MouseEvent) => { if (e.target === pressed && takesOver(e.target)) stop(e, e.target); pressed = null; };
  const start = (e: TouchEvent) => { const t = e.touches[0]; from = t && listFor(e.target) ? { x: t.clientX, y: t.clientY } : null; };
  // on a phone the tap ends here; a finger that moved was scrolling the page
  const end = (e: TouchEvent) => { const t = e.changedTouches[0]; const s = listFor(e.target); if (from && t && s && e.cancelable && Math.hypot(t.clientX - from.x, t.clientY - from.y) < 10) stop(e, s); from = null; };
  const key = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || !takesOver(e.target)) return;
    if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) stop(e, e.target); else if (e.key.length === 1) stop(e, e.target, e.key);
  };
  document.addEventListener('mousedown', down, true);
  document.addEventListener('click', click, true);
  document.addEventListener('touchstart', start, { capture: true, passive: true });
  document.addEventListener('touchend', end, { capture: true, passive: false });
  document.addEventListener('keydown', key, true);
  return () => {
    document.removeEventListener('mousedown', down, true); document.removeEventListener('click', click, true); document.removeEventListener('touchstart', start, true);
    document.removeEventListener('touchend', end, true); document.removeEventListener('keydown', key, true);
  };
}
