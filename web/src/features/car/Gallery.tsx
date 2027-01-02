'use client';
import { useEffect, useRef, useState } from 'react';
import type { Photo } from '@/lib/types';
import { photoSrc, photoSrcSet } from '@/lib/photo';
import { carFitOf } from '@/lib/car-fit';
import { loopOnSwipe, wrapIndex } from '@/lib/carousel-loop';

// REQ-144: a render at the sample car's size and facing; the zoom then keeps to the centre (its origin would move the fit)
const fitStyle = (g: Photo) => { const f = carFitOf(g); return f ? { transform: f.css, transformOrigin: '50% 50%' } : undefined; };
import { emitTrack } from '@/lib/track/emit';
import { photoLocked, type GateRules } from '@/features/phone-gate/rules';
import { usePhoneGate, useGatePassed } from '@/features/phone-gate/usePhoneGate';

// Native scroll-snap gallery (prototype .gallery): touch, trackpad and keyboard all move it;
// buttons and thumbnails scroll it. The first photo is the page's LCP image and is never lazy.
// 0280: with the phone number box on, moving past the first free photos (6 by default) asks for a mobile number first,
// then goes to the photo tapped. Every photo stays in the page's HTML (search engines and the JSON-LD see them all).
export function Gallery({ name, photos, gate }: { name: string; photos: Photo[]; gate?: GateRules | null }) {
  const track = useRef<HTMLUListElement>(null);
  const [cur, setCur] = useState(0);
  // REQ-598: the photo swiped to past the free ones stays in view, greyed, under the phone number box (a sign-in button in it)
  const [held, setHeld] = useState<number | null>(null);
  const heldRef = useRef(false);
  const passed = useGatePassed();
  const { ask, dialog } = usePhoneGate(gate);
  // r48 AN (3150): the studio renders never count against the free photos, so the car's own photos (after them) are as
  // free to see as before: the phone number box opens only past the free photos of the car's own
  const rendered = photos.filter((g) => g.generated).length;
  // the phone number box counts from the car's real photos, after its renders (3150); since 3701 the public gallery is
  // renders only, so with no real photo after them it counts from the first photo (else it would never open)
  const ungated = rendered < photos.length ? rendered : 0;
  const free = Math.max(1, gate?.free_photos ?? 4) + ungated;
  const scrollTo = (i: number, at = false) => {
    const t = track.current; if (!t) return; const n = Math.max(0, Math.min(photos.length - 1, i));
    const li = t.children[n] as HTMLElement | undefined;
    t.scrollTo({ left: li?.offsetLeft ?? 0, behavior: at ? 'instant' : window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  // what the scroll listener and the buttons call: a photo past the free ones opens the box first
  const gated = useRef<{ locked: (i: number) => boolean; open: (i: number) => void }>({ locked: () => false, open: () => undefined });
  useEffect(() => {
    gated.current = {
      locked: (i: number) => !passed && i >= ungated && photoLocked(i - ungated, photos.length - ungated, gate),
      open: (i: number) => {
        if (heldRef.current) return;
        heldRef.current = true; setHeld(i); scrollTo(i);
        const release = () => { heldRef.current = false; setHeld(null); };
        void ask('gallery', () => { gated.current.locked = () => false; release(); setCur(i); scrollTo(i); }, 
          // at once, never sliding: on its way back the gallery would pass a held photo and open the box again (REQ-1516: it could not be closed)
          () => { scrollTo(free - 1, true); setCur(free - 1); release(); });
      }
    };
  });
  // Live visitors (0086): how many different photos were looked at, told to the beacon at 3, 6 and 10 (and all)
  const seen = useRef(new Set<number>([0]));
  useEffect(() => {
    const s = seen.current; if (s.has(cur)) return; s.add(cur);
    if ([3, 6, 10, photos.length].includes(s.size)) emitTrack({ k: 'photos', d: { n: String(s.size) } });
  }, [cur, photos.length]);
  useEffect(() => {
    const t = track.current; if (!t) return;
    let tk = false;
    const on = () => { if (!tk) { tk = true; requestAnimationFrame(() => {
      tk = false; const i = Math.round(t.scrollLeft / t.clientWidth);
      // a swipe past the free photos: back to the last free one, and the box (then on to the photo swiped to; the photo is already in view, held, so no scroll event follows: the counter is set here)
      if (gated.current.locked(i)) { gated.current.open(i); return; }
      setCur(i);
    }); } };
    t.addEventListener('scroll', on, { passive: true });
    // REQ-979: a swipe at the last photo goes round to the first (and the first to the last)
    const off = loopOnSwipe(t, () => photos.length, (i) => gated.current.locked(i) ? gated.current.open(i) : scrollTo(i));
    return () => { t.removeEventListener('scroll', on); off(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [free]);
  // 2026-11-06: a mouse over the photo zooms it a little toward the pointer (motion.css, fine pointers only); this only
  // moves the zoom's origin, once a frame
  const zr = useRef(0);
  const zoomAt = (e: React.PointerEvent<HTMLUListElement>) => {
    if (e.pointerType !== 'mouse' || zr.current) return;
    const img = (e.target as Element).closest('li')?.querySelector('img'); if (!img) return;
    const x = e.clientX, y = e.clientY;
    zr.current = requestAnimationFrame(() => {
      zr.current = 0; const r = img.getBoundingClientRect(); if (!r.width) return;
      img.style.setProperty('--zx', `${Math.round(((x - r.left) / r.width) * 100)}%`);
      img.style.setProperty('--zy', `${Math.round(((y - r.top) / r.height) * 100)}%`);
    });
  };
  const go = (i: number) => { const j = wrapIndex(i, photos.length); if (gated.current.locked(j)) gated.current.open(j); else scrollTo(j); };
  if (!photos.length) return <div className="gallery"><div className="skeleton sk-img" /></div>;
  // REQ-1202: the studio's rear three-quarter is drawn from the passenger side, so a render is never called "Rear left"
  const label = (g?: (typeof photos)[number]) => (g?.generated && g.label === 'Rear left' ? 'Rear three-quarter' : g?.label);
  const altOf = (g: (typeof photos)[number]) => (g.generated ? g.alt?.replace('rear left (rendered)', 'rear three-quarter (rendered)') : g.alt);
  // r48 AN (3150): the studio renders come first, the car's own photos after them: said above the gallery, with a way
  // straight to the real photos (never hidden)
  const firstReal = photos.findIndex((g) => g.real);
  const reals = firstReal < 0 ? 0 : photos.length - firstReal;
  return (
    <div className="gallery" aria-roledescription="carousel" aria-label={`${name} photos`}>
    {rendered > 0 && (
      <p className="gallery__note small muted" data-testid="rendered-note">
        <b>Rendered photos.</b> The first {rendered === 1 ? 'photo is a studio render' : `${rendered} photos are studio renders`} made from this car&apos;s own photos.
        {reals > 0 && <> <button type="button" className="link" onClick={() => go(firstReal)} data-testid="see-real-photos">See its real photos ({reals})</button></>}
      </p>
    )}
      <span className="gallery__mark" aria-hidden="true"><i /></span>
      <ul className="gallery__track" tabIndex={0} aria-label="Photos. Use the arrow keys to move between them." ref={track}
        onPointerMove={zoomAt}
        onKeyDown={(e) => { if (e.key === 'ArrowRight') { e.preventDefault(); go(cur + 1); } if (e.key === 'ArrowLeft') { e.preventDefault(); go(cur - 1); } }}>
        {photos.map((g, i) => (
          <li key={g.path} aria-label={`${i + 1} of ${photos.length}`} className={held === i ? 'is-held' : undefined} data-wm={g.sample ? undefined : ""}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photoSrc(g)} srcSet={photoSrcSet(g)} width={g.width ?? 1800} height={g.height ?? 1200} alt={altOf(g)} sizes="(min-width: 64rem) 62vw, 100vw"
              loading={i === 0 ? 'eager' : 'lazy'} fetchPriority={i === 0 ? 'high' : undefined} decoding="async" style={fitStyle(g)} />
            {held === i && <a className="btn btn--primary gallery__signin" href={`/sign-in?next=${encodeURIComponent(typeof location === 'undefined' ? '/' : location.pathname)}`} data-testid="gallery-signin">Sign in</a>}
            {g.placeholder && <span className="gallery__sample" data-testid="photos-coming-soon">Photos coming soon</span>}
          </li>
        ))}
      </ul>
      <div className="gallery__ui">
        <span className="gallery__count"><b className="num">{cur + 1} / {photos.length}</b> <span>{label(photos[cur])}{photos[cur]?.generated ? ' (rendered)' : photos[cur]?.real && rendered > 0 ? ' (real photo)' : ''}</span></span>
        <span className="row">
          <button type="button" className="icon-btn" aria-label="Previous photo" onClick={() => go(cur - 1)} title={cur === 0 ? 'Goes to the last photo' : undefined}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4l-6 6 6 6" fill="none" stroke="currentColor" strokeWidth="2" /></svg></button>
          <button type="button" className="icon-btn" aria-label="Next photo" onClick={() => go(cur + 1)} title={cur === photos.length - 1 ? 'Goes back to the first photo' : undefined}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 4l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" /></svg></button>
        </span>
      </div>
      <ul className="gallery__thumbs" aria-label="Choose a photo">
        {photos.map((g, i) => (
          <li key={g.path}><button type="button" aria-label={`Photo ${i + 1}: ${label(g) ?? ''}`} aria-current={i === cur} onClick={() => go(i)}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photoSrc(g)} srcSet={photoSrcSet(g)} width={g.width ?? 1800} height={g.height ?? 1200} alt="" sizes="120px" loading="lazy" decoding="async" style={fitStyle(g)} />
          </button></li>
        ))}
      </ul>
      {dialog}
    </div>
  );
}
