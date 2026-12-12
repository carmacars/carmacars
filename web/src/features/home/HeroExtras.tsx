'use client';
import { useEffect, useRef, useState } from 'react';
import { extraIndex } from './hero-extras';

// REQ-894: the extras line under the hero's "Book with an extra". The one shown follows the scroll position (no timer);
// all of them stay in the page text for readers and search engines, only the current one is drawn.
export function HeroExtras({ items }: { items: string[] }) {
  const [i, setI] = useState(0);
  const ref = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (items.length < 2) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      const hero = ref.current?.closest('.hero') as HTMLElement | null;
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
    <ul className="hero-extras" ref={ref} aria-label="Extras you can add" data-testid="hero-extras" data-on={i}>
      {items.map((n, k) => <li key={n} className={k === i ? 'is-on' : undefined} data-testid="hero-extra">{n}</li>)}
    </ul>
  );
}
