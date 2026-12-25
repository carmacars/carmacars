import type { SlotPhoto, Photo } from '@/lib/types';
import { photoSrc, photoSrcSet } from '@/lib/photo';
import { ownSrcSet } from '@/lib/photo-fit';
import { CARD_FADE, CARD_STEP, cardKeyframes } from '@/lib/studio-covers';
import { carFitOf } from '@/lib/car-fit';

// Images come pre-sized from the photo pipeline (docs/blueprint/09-listing-pipeline.md); nothing is
// resized in the Worker. Width and height are always set; the page's largest image is never lazy.
/** REQ-108: the credit of a licensed section photo, always visible: "Photo: <author>, <licence>, <source>". */
export function SlotCredit({ p }: { p: SlotPhoto | null }) {
  const c = p?.credit;
  if (!c?.author || !c.licence || !/^https:\/\//.test(c.source_url ?? '')) return null;
  return (
    <small className="slot-credit" data-testid="slot-credit">
      Photo: <a className="link" href={c.source_url} target="_blank" rel="noopener">{c.author}</a>,{' '}
      {c.licence_url && /^https:\/\//.test(c.licence_url) ? <a className="link" href={c.licence_url} target="_blank" rel="license noopener">{c.licence}</a> : c.licence}, {c.source_name || 'Wikimedia Commons'}
    </small>
  );
}

export function SlotPicture({ p, eager = false, sizes = '100vw', alt }: { p: SlotPhoto | null; eager?: boolean; sizes?: string; alt?: string }) {
  if (!p) return null;
  return (
    <>
    <picture>
      <source media="(min-width: 48rem)" srcSet={ownSrcSet({ ...p.wide, alt: p.alt }) ?? photoSrc({ ...p.wide, alt: p.alt })} sizes={sizes} width={p.wide.width} height={p.wide.height} />
      <img src={photoSrc({ ...p.tall, alt: p.alt })} srcSet={ownSrcSet({ ...p.tall, alt: p.alt })} width={p.tall.width} height={p.tall.height} alt={alt ?? p.alt} sizes={sizes}
        loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : undefined} decoding="async" />
    </picture>
    <SlotCredit p={p} />
    </>
  );
}

export function CarImage({ p, eager = false, sizes = '(min-width: 64rem) 33vw, 100vw', alt, width = 1800, height = 1200, fit = false }: { p: Photo | null; eager?: boolean; sizes?: string; alt?: string; width?: number; height?: number; fit?: boolean }) {
  if (!p) return <div className="skeleton sk-img" aria-hidden="true" />;
  const srcSet = photoSrcSet(p);
  // REQ-144: a public card's car at the sample car's size and facing (the image only, never the text over it)
  const f = fit ? carFitOf(p) : null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={photoSrc(p)} srcSet={srcSet} sizes={sizes} width={p.width ?? width} height={p.height ?? height} alt={alt ?? p.alt}
      loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : undefined} decoding="async" style={f ? { transform: f.css } : undefined} />
  );
}

/** r48 (3040): real cars' studio covers shown in turn over a sample photo (lib/studio-covers.ts), a CSS cross-fade with no
 *  script; they fill the photo's own box (no layout shift), and the sample photo shows through until the first one loads.
 *  Reduced motion: the first one only. */
export function StudioTurn({ photos, sizes = '(min-width: 64rem) 33vw, 100vw' }: { photos: Photo[]; sizes?: string }) {
  const n = photos.length;
  if (!n) return null;
  // 5080: the cars are cutouts on the one identical room: the room once, under the cars that turn
  const plate = photos.find((p) => p.plate)?.plate;
  return (
    <span className="car-card__studio" aria-hidden="true" data-testid="card-studio" data-count={n}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {plate && <img className="car-card__studio-plate" src={photoSrc({ path: plate, width: 1800, alt: 'Car rental studio' })} width={1800} height={1200} alt="" loading="lazy" decoding="async" data-testid="card-studio-plate" />}
      {n > 1 && <style>{`${cardKeyframes(n)}.car-card__studio[data-count="${n}"] img{animation:card-studio-${n} ${n * CARD_STEP}s linear infinite}`}</style>}
      {photos.map((p, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={p.path} src={photoSrc(p)} srcSet={photoSrcSet(p)}
          sizes={sizes} width={p.width ?? 1800} height={p.height ?? 1200} alt="" loading="lazy" decoding="async"
          style={{ ...(n > 1 ? { animationDelay: `${i === 0 ? -CARD_FADE : i * CARD_STEP - CARD_FADE}s` } : { opacity: 1 }), transform: carFitOf(p)?.css }} />))}
    </span>
  );
}

