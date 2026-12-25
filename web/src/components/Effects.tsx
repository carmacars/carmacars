'use client';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { motionOK } from '@/lib/motion';
import { hydrated } from '@/portable/motion/runtime';
import { cardPhotos } from '@/lib/card-photos';
import { CAR_OUTLINE_SVG, PHOTO_SELECTOR, SAMPLE_FALLBACK, fallbackStep, imageBroken } from '@/lib/car-placeholder';

// The site's motion runtime (src/styles/motion.css, docs/changes/2026-10-21-motion.md). One listener set for the
// whole app, no library:
// - scroll effects of the prototype (fx-*): scroll-driven animations natively, IntersectionObserver elsewhere;
// - page transitions: a link click inside the site runs as a View Transition (old page out, new page in) where the
//   browser has them, with a red progress line while the next page loads; elsewhere, or when the page takes longer
//   than the transition may wait, the new page settles in with a CSS entrance;
// - scroll reveals: cards and sections that are still below the viewport rise in once, staggered;
// - lazy images fade in from a blur when they arrive; numbers marked data-count count up when they come into view;
// - a ripple from the pointer on buttons;
// - the car cards' photos (hover, swipe, arrow keys) and their drive-off on a click (src/lib/card-photos.ts, r50 5030);
//   the cards rise in only in the public lists (the fleet grids and the home rail), staggered.
// Nothing on screen at first paint is hidden or changed (no LCP or CLS cost), and nothing runs under
// prefers-reduced-motion (the end-to-end tests run that way).
const REVEAL = '.fleet-grid .car-card, .rail .car-card, .section-head, .seq > li, .review, .twofacts > div, .band__copy, .how-full__step, .faq details, .pt-card, .cover__opts > li, .hub-card, [data-reveal]';
const WAIT_MS = 220; // the longest a View Transition holds the old page while the next one loads

type DocVT = Document & { startViewTransition?: (cb: () => Promise<void>) => { finished: Promise<void>; ready: Promise<void> } };

// an element React has finished hydrating (or rendered itself)
const owned = hydrated;
// REQ-1059 (4z): an element React does not own yet is waiting for its hydration only when it sits in a streamed part: the
// outermost such element under one React owns follows a Suspense marker (comment $, $? or $!) or is still in the hidden
// holder of a streamed part (div hidden id S:n). One a script put in (a widget, a test) is not React's and is changed at once.
const pendingHydration = (el: Element): boolean => {
  let c: Element = el;
  for (let p = c.parentElement; p; c = p, p = p.parentElement) {
    if (!owned(p)) continue;
    if (c.matches('div[hidden][id^="S:"]')) return true;
    for (let n = c.previousSibling; n; n = n.previousSibling) {
      if (n.nodeType === 8) {
        const d = (n as Comment).data;
        if (/^\$[?!]?$/.test(d)) return true; // opening marker of a Suspense part
        if (d === '/$') return false; // end of an earlier part: this one is outside any
        continue; // a text separator (<!-- -->) or another marker
      }
      if (n.nodeType === 1 && owned(n as Element)) return false;
    }
    return false;
  }
  return true; // nothing above it is React's yet: the page itself has not hydrated
};

// REQ-318 (Dec 23): a phone does not lay out the cards far down /cars (content-visibility on their list item, styles/pages.css). Asking for
// such a card's own position made the browser lay out each of them, one by one: 1.1 s on a phone. The list item has the same place.
const boxOf = (el: Element): Element => (el.classList.contains('car-card') && el.parentElement) || el;

export function Effects() {
  const path = usePathname();

  // prototype scroll effects (unchanged)
  useEffect(() => {
    document.documentElement.classList.add('js');
    const native = CSS.supports?.('animation-timeline: view()');
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const io = native || reduce || !('IntersectionObserver' in window) ? null
      : new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('is-in'); io?.unobserve(e.target); } }), { rootMargin: '0px 0px -12% 0px', threshold: 0.08 });
    // R48: only what React already owns (a part streamed in after the shell waits for its hydration: React #418)
    const seen = new WeakSet<Element>();
    let tries = 0, t = 0;
    const take = () => {
      let waiting = false;
      document.querySelectorAll('.fx-wipe, .fx-line, .fx-grow-y').forEach((e) => {
        if (seen.has(e)) return;
        if (!owned(e)) { waiting = true; return; }
        seen.add(e);
        if (io) io.observe(e); else e.classList.add('is-in');
      });
      if (waiting && ++tries <= 25) t = window.setTimeout(take, 400);
    };
    take();
    return () => { window.clearTimeout(t); io?.disconnect(); };
  }, [path]);

  // r50 hotfix2: a car photo that does not load (a missing file, the photo host down) shows the branded placeholder,
  // never the browser's broken-image icon ("?" on an iPhone)
  useEffect(() => {
    const SEL = PHOTO_SELECTOR;
    const broken = (img: HTMLImageElement) => {
      const box = img.closest('.pu-photo');
      if (box && fallbackStep(img) === 'sample') {
        // the site's own sample photo, said to be one (never passed off as the car)
        img.dataset.fallback = 'sample'; img.removeAttribute('srcset'); img.removeAttribute('sizes'); img.src = SAMPLE_FALLBACK;
        if (!box.querySelector('.pu-photo__sample')) box.insertAdjacentHTML('beforeend', '<span class="pu-photo__sample">Sample photo</span>');
        return;
      }
      img.style.visibility = 'hidden';
      if (!box) return;
      box.classList.add('pu-photo--empty');
      box.querySelector('.pu-photo__sample')?.remove();
      // the car outline in its place (the photo box has no outline of its own when its file was the only content)
      if (!box.querySelector('[data-car-placeholder]')) box.insertAdjacentHTML('beforeend', CAR_OUTLINE_SVG);
    };
    // Only a photo React already owns is changed: a part streamed in after the shell hydrates later, and a photo of it
    // changed before then fails that hydration (React #418, Dec 11: every car photo missing on the preflight stack).
    // A photo not owned yet waits for its hydration while it is in a streamed part (pendingHydration), at most 2 minutes;
    // a photo a script added is changed at once. Dec 12: 5 seconds was too short: a slow streamed part (Admin car, owner and booking pages,
    // the owner sign and checkout pages) hydrated later, and the placeholder put in before then failed it (React #418).
    const waiting = new Map<HTMLImageElement, number>();
    let t = 0;
    const retry = () => {
      t = 0;
      waiting.forEach((n, img) => {
        if (owned(img) || !pendingHydration(img) || n >= 300) { waiting.delete(img); broken(img); } else waiting.set(img, n + 1);
      });
      if (waiting.size) t = window.setTimeout(retry, 400);
    };
    const handle = (img: HTMLImageElement) => {
      if (owned(img) || !pendingHydration(img)) { broken(img); return; }
      if (!waiting.has(img)) waiting.set(img, 0);
      if (!t) t = window.setTimeout(retry, 400);
    };
    const onError = (e: Event) => { const el = e.target; if (el instanceof HTMLImageElement && el.matches(SEL)) handle(el); };
    document.addEventListener('error', onError, true);
    document.querySelectorAll<HTMLImageElement>(SEL).forEach((img) => { if (imageBroken(img)) handle(img); });
    return () => { window.clearTimeout(t); document.removeEventListener('error', onError, true); };
  }, [path]);

  // page transitions: link clicks, back and forward
  useEffect(() => {
    if (!motionOK()) return;
    const bar = document.createElement('div'); bar.className = 'nav-progress'; bar.setAttribute('aria-hidden', 'true'); document.body.appendChild(bar);
    let timer = 0, raf = 0, resolve: (() => void) | null = null;
    const enter = () => {
      const main = document.getElementById('main'); if (!main) return;
      main.classList.remove('page-enter'); void main.offsetWidth; main.classList.add('page-enter');
      const off = () => main.classList.remove('page-enter');
      main.addEventListener('animationend', off, { once: true }); window.setTimeout(off, 700);
    };
    const stopBar = () => { window.clearTimeout(timer); if (bar.classList.contains('is-on')) { bar.classList.remove('is-on'); bar.classList.add('is-done'); } };
    // Next writes the new address when the new page is committed: that is the moment the page has changed
    const watch = (from: string, covered: { v: boolean }) => {
      cancelAnimationFrame(raf);
      const t0 = performance.now();
      const tick = () => {
        if (location.href !== from) {
          stopBar();
          if (resolve) resolve(); else if (!covered.v || performance.now() - t0 > WAIT_MS) enter();
          return;
        }
        if (performance.now() - t0 > 15000) { stopBar(); return; }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download') || a.dataset.noTransition !== undefined) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname.startsWith('/api/') || /\.(pdf|xml|txt|csv|ics|zip|png|jpe?g|webp)$/i.test(url.pathname)) return;
      if (url.pathname === location.pathname && url.search === location.search) return; // a hash link or the same page
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { bar.classList.remove('is-done'); void bar.offsetWidth; bar.classList.add('is-on'); }, 120);
      const covered = { v: false };
      const d = document as DocVT;
      // r50 (5030): a car card driving off keeps moving while the car page loads (a View Transition would freeze it)
      if (d.startViewTransition && document.visibilityState === 'visible' && !a.closest('.car-card.is-driving')) {
        // r50: a car card opens its car page with its photo growing into the page's first photo (motion-kit.css names
        // the car page's photo mo-car-hero); this page's own car photo, if any, steps aside so the name is unique
        const card = /^\/cars\/[^/]+\/?$/.test(url.pathname) ? a.closest('.car-card')?.querySelector<HTMLElement>('.car-card__media') : null;
        const own = card ? document.querySelector<HTMLElement>('.gallery__track > li:first-child > img') : null;
        if (card) { card.style.viewTransitionName = 'mo-car-hero'; if (own) own.style.viewTransitionName = 'none'; }
        const unname = () => { if (card) card.style.viewTransitionName = ''; if (own) own.style.viewTransitionName = ''; };
        window.setTimeout(unname, 1200);
        try {
          const t = d.startViewTransition(() => new Promise<void>((res) => {
            const done = () => { if (resolve === done) resolve = null; res(); };
            resolve = done; window.setTimeout(done, WAIT_MS);
          }));
          covered.v = true; t.ready.catch(() => {}); t.finished.catch(() => {}); (t as { updateCallbackDone?: Promise<void> }).updateCallbackDone?.catch(() => {});
        } catch { covered.v = false; }
      }
      watch(location.href, covered);
    };
    const onPop = () => { window.setTimeout(enter, 0); };
    // Chrome rejects a view transition's promise with InvalidStateError "Page already revealed" when the page changes under
    // a running transition (the CSS cross-page transition and the click transition above overlap). Nothing is lost; it
    // only showed as an uncaught error in the logs.
    const onReject = (e: PromiseRejectionEvent) => { const r = e.reason as { name?: string; message?: string } | null; if (r?.name === 'InvalidStateError' && /transition/i.test(r.message ?? '')) e.preventDefault(); };
    window.addEventListener('unhandledrejection', onReject);
    document.addEventListener('click', onClick, true);
    window.addEventListener('popstate', onPop);
    return () => { window.removeEventListener('unhandledrejection', onReject); document.removeEventListener('click', onClick, true); window.removeEventListener('popstate', onPop); window.clearTimeout(timer); cancelAnimationFrame(raf); bar.remove(); };
  }, []);

  // REQ-1044: a side column taller than the screen does not stick (sticky, its lower cards such as View as could not be reached)
  useEffect(() => {
    // a column React has not hydrated yet is looked at again a moment later (REQ-1307: a class put on it before that is a hydration mismatch)
    let later = 0, tries = 0;
    const tall = () => {
      let waiting = false;
      document.querySelectorAll<HTMLElement>('.pt-split__aside').forEach((a) => { if (!owned(a)) waiting = true; else a.classList.toggle('is-tall', a.offsetHeight > window.innerHeight - 96); });
      if (waiting && ++tries <= 25) { window.clearTimeout(later); later = window.setTimeout(tall, 400); }
    };
    const ro = 'ResizeObserver' in window ? new ResizeObserver(tall) : null;
    const seen = new WeakSet<Element>();
    // a side column streamed in after this ran (a loading.tsx boundary) is watched too (Dec 12: the owner page's was not)
    const watch = () => { document.querySelectorAll<HTMLElement>('.pt-split__aside').forEach((a) => { if (!seen.has(a)) { seen.add(a); ro?.observe(a); } }); tall(); };
    let raf = 0;
    const mo = new MutationObserver(() => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; watch(); }); });
    const main = document.getElementById('main');
    if (main) mo.observe(main, { childList: true, subtree: true });
    watch();
    window.addEventListener('resize', tall, { passive: true });
    return () => { ro?.disconnect(); mo.disconnect(); cancelAnimationFrame(raf); window.clearTimeout(later); window.removeEventListener('resize', tall); };
  }, [path]);

  // reveals, image fade-in, counters (and again for what client components add later)
  useEffect(() => {
    if (!motionOK() || !('IntersectionObserver' in window)) return;
    const vh = () => window.innerHeight || document.documentElement.clientHeight;
    const done = new WeakSet<Element>();
    const io = new IntersectionObserver((es) => {
      const inView = es.filter((e) => e.isIntersecting).map((e) => e.target as HTMLElement)
        .sort((x, y) => { const a = x.getBoundingClientRect(), b = y.getBoundingClientRect(); return a.top - b.top || a.left - b.left; });
      inView.forEach((el, i) => {
        io.unobserve(el);
        if (el.classList.contains('fx-rv')) {
          el.style.setProperty('--rv-d', `${Math.min(i, 6) * 70}ms`);
          el.classList.add('is-in');
          const clean = () => { el.classList.remove('fx-rv', 'is-in'); el.style.removeProperty('--rv-d'); };
          window.setTimeout(clean, 1300 + Math.min(i, 6) * 70);
        }
        if (el.dataset.count !== undefined) countUp(el);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });

    const imgDone = (img: HTMLImageElement) => {
      img.classList.add('img-in');
      requestAnimationFrame(() => { img.classList.remove('img-wait'); window.setTimeout(() => img.classList.remove('img-in'), 950); });
    };
    let retries = 0;
    const scan = () => {
      const h = vh();
      // read every position first, then write the classes (no forced layout between reads)
      const w = window.innerWidth || h;
      const later: HTMLElement[] = [];
      let waiting = false;
      document.querySelectorAll<HTMLElement>(REVEAL).forEach((el) => {
        if (done.has(el)) return;
        // R48: a part streamed in after the shell (a loading.tsx boundary) is in the page before React hydrates it; a class
        // added to it then is a hydration mismatch (React #418 on portal pages). It is looked at again a moment later.
        if (!owned(el)) { waiting = true; return; }
        done.add(el);
        // Dec 12 (REQ-1044): never in a side column (sticky: its lower cards never scroll into view, so they stayed invisible)
        if (el.closest('dialog, .popover, .filters, .menu-panel, [hidden], .pt-split__aside')) return;
        const r = boxOf(el).getBoundingClientRect();
        // below the fold only, and never a card off to the side (a horizontal rail: it would wait for good)
        if (r.top > h && r.height > 0 && r.left < w && r.right > 0) later.push(el);
      });
      document.querySelectorAll<HTMLElement>('[data-count]').forEach((el) => {
        if (done.has(el)) return;
        if (!owned(el)) { waiting = true; return; }
        done.add(el);
        if (el.getBoundingClientRect().top > h) io.observe(el);
      });
      // Dec 12 (REQ-1073): a tab in the background (automation, a tab opened behind) never runs the observer, so nothing is held back there
      if (document.visibilityState === 'visible') later.forEach((el) => { el.classList.add('fx-rv'); io.observe(el); });
      document.querySelectorAll<HTMLImageElement>('img[loading="lazy"]').forEach((img) => {
        if (done.has(img)) return;
        if (!owned(img)) { waiting = true; return; }
        done.add(img);
        if (img.complete) return;
        img.classList.add('img-wait');
        const go = () => imgDone(img);
        img.addEventListener('load', go, { once: true }); img.addEventListener('error', go, { once: true });
      });
      if (waiting && ++retries <= 25) window.setTimeout(scan, 400);  // for 10 seconds at most
    };
    let raf = 0;
    const later = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; scan(); }); };
    // the first scan when the browser is idle: off the hydration's main-thread work (only what is below the fold changes)
    const ric = typeof window.requestIdleCallback === 'function';
    const idle = ric ? window.requestIdleCallback(scan, { timeout: 600 }) : setTimeout(scan, 150);
    const mo = new MutationObserver(later);
    const main = document.getElementById('main');
    if (main) mo.observe(main, { childList: true, subtree: true });
    // a safety net: anything still waiting once it is above the bottom of the screen (a fast fling, a resize) shows
    let sraf = 0;
    const net = () => { if (sraf) return; sraf = requestAnimationFrame(() => {
      sraf = 0; const h = vh();
      document.querySelectorAll<HTMLElement>('.fx-rv:not(.is-in)').forEach((el) => {
        if (boxOf(el).getBoundingClientRect().top < h) { io.unobserve(el); el.classList.add('is-in'); window.setTimeout(() => el.classList.remove('fx-rv', 'is-in'), 1300); }
      });
    }); };
    window.addEventListener('scroll', net, { passive: true });
    window.addEventListener('resize', net, { passive: true });
    // a control reached by Tab, a #link or a tool shows at once (a hidden card must never hold a button)
    const show = (e: Event) => { const el = (e.target as Element | null)?.closest?.('.fx-rv:not(.is-in)') as HTMLElement | null; if (el) { io.unobserve(el); el.classList.add('is-in'); window.setTimeout(() => el.classList.remove('fx-rv', 'is-in'), 1300); } };
    document.addEventListener('focusin', show);
    return () => { document.removeEventListener('focusin', show); if (ric) window.cancelIdleCallback(idle as number); else clearTimeout(idle as ReturnType<typeof setTimeout>); io.disconnect(); mo.disconnect(); cancelAnimationFrame(raf); cancelAnimationFrame(sraf); window.removeEventListener('scroll', net); window.removeEventListener('resize', net); };
  }, [path]);

  // the car cards' photos: hover cycles them, a swipe moves through them (one listener set for every card)
  // the car page is fetched ahead while the car drives off (Dec 11), so it shows as soon as the car has left
  const router = useRouter();
  useEffect(() => cardPhotos({ prefetch: (href) => router.prefetch(href) }), [router]);

  // ripple from the pointer on buttons
  useEffect(() => {
    if (!motionOK()) return;
    const on = (e: PointerEvent) => {
      const b = (e.target as Element | null)?.closest?.('.btn') as HTMLElement | null;
      if (!b || b.matches('[disabled], [aria-disabled="true"]')) return;
      const r = b.getBoundingClientRect();
      b.style.setProperty('--rx', `${e.clientX - r.left}px`); b.style.setProperty('--ry', `${e.clientY - r.top}px`);
      b.classList.remove('is-ripple'); void b.offsetWidth; b.classList.add('is-ripple');
      window.setTimeout(() => b.classList.remove('is-ripple'), 600);
    };
    document.addEventListener('pointerdown', on, { passive: true });
    // spotlight under the pointer on every button, and a small magnetic pull on the primary one (mouse only)
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    let held: HTMLElement | null = null;
    const move = (e: PointerEvent) => {
      const b = (e.target as Element | null)?.closest?.('.btn') as HTMLElement | null;
      if (held && held !== b) { held.style.removeProperty('--mag-x'); held.style.removeProperty('--mag-y'); held = null; }
      if (!b || b.matches('[disabled], [aria-disabled="true"]')) return;
      const r = b.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
      b.style.setProperty('--mx', `${dx}px`); b.style.setProperty('--my', `${dy}px`);
      if (b.classList.contains('btn--primary')) {
        b.style.setProperty('--mag-x', `${((dx / r.width - 0.5) * 6).toFixed(1)}px`); b.style.setProperty('--mag-y', `${((dy / r.height - 0.5) * 4).toFixed(1)}px`); held = b;
      }
    };
    if (fine) document.addEventListener('pointermove', move, { passive: true });
    return () => { document.removeEventListener('pointerdown', on); document.removeEventListener('pointermove', move); };
  }, []);

  return null;
}

// Counts the first number in the element up from zero, in the text node itself (React keeps its reference), and
// ends on the exact original text. The element keeps its width (it is a block, the digits are tabular).
function countUp(el: HTMLElement) {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let node: Text | null = null;
  while (w.nextNode()) { const t = w.currentNode as Text; if (/\d/.test(t.nodeValue ?? '')) { node = t; break; } }
  if (!node) return;
  const original = node.nodeValue ?? '';
  const m = original.match(/\d[\d,]*(\.\d+)?/); if (!m) return;
  const target = Number(m[0].replace(/,/g, '')); if (!Number.isFinite(target) || target === 0) return;
  const dec = m[1] ? m[1].length - 1 : 0; const grouped = m[0].includes(',');
  const before = original.slice(0, m.index), after = original.slice((m.index ?? 0) + m[0].length);
  const fmt = (v: number) => grouped ? v.toLocaleString('en-CA', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : v.toFixed(dec);
  const t0 = performance.now(), dur = 300; // r50: every UI move 300 ms or less (the owner's rule)
  el.classList.add('is-counting');
  let last = original;
  const step = (now: number) => {
    if (!node || node.nodeValue !== last) { el.classList.remove('is-counting'); return; } // React changed it: stop
    const p = Math.min(1, (now - t0) / dur); const e = 1 - Math.pow(1 - p, 3);
    last = p < 1 ? before + fmt(target * e) + after : original;
    node.nodeValue = last;
    if (p < 1) requestAnimationFrame(step); else el.classList.remove('is-counting');
  };
  requestAnimationFrame(step);
}
