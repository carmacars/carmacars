'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';

// R50 hotfix (docs/changes/2026-11-25-r50-hotfix.md): the portal's top bar keeps only the essentials (the portal name, the
// bell, this menu and the main menu). Everything else that was on the bar (Profile, Academy, the assistant, What's new, the
// guide, Guide me, Report a bug, Sign out) is in this account menu: nothing is removed, only moved.
// The closed panel is hidden with visibility (never display: none), so a dialog one of its items opens (the assistant,
// What's new, Report a bug) still shows, and takes clicks, after the menu closes (core.css).
// Keyboard: the button says it opens a menu; opening moves focus to the first item; Escape closes and returns focus to the
// button, except while an item's dialog is open (Escape is the dialog's); focus moving to something outside closes it.
// REQ-158 (Nov 28, "None of the buttons under account even work" on his phone): a tap on a phone (Safari) does not focus
// the button tapped, so the focused first item lost focus to nothing (relatedTarget null) and the blur closed the menu
// before the tap's click arrived: the click then fell on a hidden panel. Focus going nowhere no longer closes it; a tap
// outside does (pointerdown, below).
const ITEMS = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';
const dialogOpen = () => !!document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]');

// REQ-984: the same menu is the top bar's Create button (icon plus, its own test id).
// REQ-984 (Dec 12, "when I click create and click one of the buttons don't work. It just closes the menu"): a tap on a link to
// another page closed the menu at once, and the page (an Admin page takes a few seconds) arrived later, so the tap looked dead.
// Now the menu stays open with the item marked "Opening" until the new page is there (the address changes), then closes.
export function AccountMenu({ children, label = 'Account', icon = 'user', testId = 'account-menu', className = '' }: { children: React.ReactNode; label?: string; icon?: 'user' | 'plus'; testId?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const [going, setGoing] = useState<string | null>(null);
  const path = usePathname();
  const [seen, setSeen] = useState(path);
  if (seen !== path) { setSeen(path); setOpen(false); setGoing(null); }
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = (focusButton: boolean) => { setOpen(false); if (focusButton) btn.current?.focus(); };

  useEffect(() => { box.current?.querySelectorAll('[data-going]').forEach((e) => e.removeAttribute('data-going')); }, [path]);

  // Dec 12 (Abbas: "None of these buttons work", a page left open from before a deploy): a client navigation that has not
  // arrived after 6 s opens the page as a full load instead, so a tapped item always gets there
  useEffect(() => {
    if (!going) return;
    const hard = window.setTimeout(() => window.location.assign(going), 6000);
    const t = window.setTimeout(() => { setGoing(null); setOpen(false); }, 15000);
    return () => { window.clearTimeout(hard); window.clearTimeout(t); };
  }, [going]);

  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLElement>(ITEMS)?.focus();
    const away = (e: PointerEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !dialogOpen()) { setOpen(false); btn.current?.focus(); } };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  return (
    <div ref={box} className={`hd-more${open ? ' is-open' : ''}${going ? ' is-going' : ''}${className ? ` ${className}` : ''}`} data-testid={testId} aria-busy={going ? true : undefined}
      onBlur={(e) => {
        // Dec 12 (Abbas, iPhone: "It just closes the menu when I click on one of the buttons"): Safari does not focus a tapped
        // link, it focuses the nearest focusable box around it, here <main tabindex=-1> (app/layout.tsx), which holds this
        // menu. That blur closed the menu before the tap's click arrived, so the click fell on a hidden panel. Focus moving to a
        // box around the menu is not leaving it; only focus moving to something else closes it (and a tap outside, below).
        const to = e.relatedTarget as Node | null;
        if (open && to && box.current && !box.current.contains(to) && !to.contains(box.current)) setOpen(false);
      }}>
      <button ref={btn} type="button" className="btn btn--quiet btn--sm hd-act hd-more__btn" aria-haspopup="true" aria-expanded={open} aria-controls={id} title={label}
        onClick={() => setOpen((v) => !v)} data-testid={`${testId}-button`}>
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{icon === 'plus' ? <path d="M12 5v14M5 12h14" /> : <><circle cx="12" cy="8" r="3.5" /><path d="M5 20c.6-3.6 3.2-5.5 7-5.5s6.4 1.9 7 5.5" /></>}</svg>
        <span className="hd-lbl">{label}</span>
      </button>
      {/* an item's own click runs first (a dialog it opens is modal: the button behind it cannot take focus); then the menu closes */}
      <div ref={panel} id={id} className="hd-more__panel" data-testid={`${testId}-panel`}
        onClick={(e) => {
          const t = e.target as Element;
          // an item that opens its own list inside the panel (Guide me) keeps the menu open: a closed panel is 0 by 0 and clips it
          if (t.closest('button[aria-haspopup="true"][aria-expanded]')) return;
          const a = t.closest('a[href]');
          if (a && !t.closest('dialog') && !(e.metaKey || e.ctrlKey || e.shiftKey)) {
            const to = new URL((a as HTMLAnchorElement).href, window.location.href);
            if (to.origin === window.location.origin && to.pathname !== window.location.pathname) {
              // another page: stay open, marked, until it arrives (the address change above closes the menu)
              a.setAttribute('data-going', 'true');
              setGoing(to.href);
              return;
            }
          }
          if (t.closest('a, button') && !t.closest('dialog')) close(!dialogOpen());
        }}>
        {children}
      </div>
    </div>
  );
}
