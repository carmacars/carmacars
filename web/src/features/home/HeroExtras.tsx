'use client';
import { useEffect, useRef, useState } from 'react';
import { extraIndex } from './hero-extras';

// REQ-894: the word wheel under the hero's "Book with an extra", after Boook's home hero (boook.ca HeroSection): the extra in the
// middle follows the scroll position (no timer) with the one before and after it faded; all stay in the page text.
export function HeroExtras({ items }: { items: string[] }) {
  const [i, setI] = useState(0);
  const ref = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (items.length < 2) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      const hero = ref.current?.closest('.hero') as HTMLElement | null;
      const pin = hero?.parentElement?.classList.contains('hero-pin') ? hero.parentElement : null;
      if (pin && hero && getComputedStyle(hero).position === 'sticky') {
        // desktop: the hero stays in view while the extras step through (the form stays visible); the scroll inside the pin picks the extra
        const head = parseFloat(getComputedStyle(hero).top) || 0;
        setI(extraIndex(head - pin.getBoundingClientRect().top, Math.max(1, pin.offsetHeight - hero.offsetHeight), items.length));
        return;
      }
      const range = Math.max(240, (hero?.offsetHeight ?? window.innerHeight) * 0.7);
      setI(extraIndex(window.scrollY, range, items.length));
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); if (raf) cancelAnimationFrame(raf); };
  }, [items.length]);
  if (!items.length) return null;
  return (
    <div className="hero-extras" aria-label="Extras you can add" data-testid="hero-extras" data-on={i}>
      <ul ref={ref} style={{ transform: `translateY(calc(${1 - i} * var(--hx-h)))` }}>
        {items.map((n, k) => <li key={n} className={k === i ? 'is-on' : Math.abs(k - i) === 1 ? 'is-near' : undefined} data-testid="hero-extra">{n}</li>)}
      </ul>
    </div>
  );
}
