import type { CSSProperties } from 'react';
import { SlotCredit, SlotPicture } from '@/components/Picture';
import { photoUrl } from '@/lib/photo';
import { carPlace, slotScene, type SiteCutout } from '@/lib/slot-cars';
import type { SlotPhoto } from '@/lib/types';
<<<<<<< HEAD
import type { StudioCover } from '@/lib/studio-covers';
import { FADE, STEP, driveKeyframes, heroKeyframes } from '@/features/home/hero-keyframes';

/** The neutral studio photo shown where no car has a passed studio render yet (release 50, 3701). */
export const STUDIO_PLACEHOLDER = '/studio/coming-soon.jpg';
/** The most cars the hero shows in turn. */
export const REEL_MAX = 6;

// Release 50 (3701). The owner (Nov 24): the hero and the home sections must show the same studio renders as the listings
// (the same cropped car, the same angle, the same plate). Before, these sections cut real cars out of whatever photo the
// cutout chain found (an owner's photo, a check-in photo, a stock photo) and stood them on a drawn plate, so the hero never
// matched the listings. Now a section that still has its built-in sample photo (the stand-in) shows the studio renders that
// passed the gate (app.site_studio_covers: the side profile, the cover of every listing), whole, in turn (6 seconds a car,
// a 1-second fade, pure CSS; reduced motion: the first); with none yet, the neutral studio photo. A section photo an
// Admin replaced in Site content is shown as it is.
// `offset` starts the reel at another car (the 10th is offset 9), so two sections of one page never show the same car at the
// same time; `drive` makes the cars arrive from the right and drive off to the left in turn instead of fading.
export function SlotCars({ slot, photo, studio, eager = false, sizes = '100vw', offset = 0, drive = false }: { slot: string; photo: SlotPhoto | null; studio: readonly StudioCover[]; eager?: boolean; sizes?: string; offset?: number; drive?: boolean }) {
  if (photo && !isStandIn(slot, photo)) return <SlotPicture p={photo} eager={eager} sizes={sizes} />;
  const all = studio.filter((c) => c.path);
  const k0 = all.length ? offset % all.length : 0;
  const cars = [...all.slice(k0), ...all.slice(0, k0)].slice(0, REEL_MAX);
  if (!cars.length) {
    return (
      <span className="studio-reel" data-testid="studio-reel" data-slot={slot} data-count={0}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={STUDIO_PLACEHOLDER} width={1800} height={1200} alt="" sizes={sizes} loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : undefined} decoding="async" style={{ opacity: 1 }} />
      </span>
    );
  }
  const n = cars.length;
  return (
    <span className="studio-reel" data-testid="studio-reel" data-slot={slot} data-count={n} data-mode={drive ? 'drive' : 'fade'} aria-hidden="true">
      {n > 1 && <style>{drive ? `${driveKeyframes(n)}.studio-reel[data-mode="drive"][data-count="${n}"] img{animation:reel-drive-${n} ${n * STEP}s linear infinite}` : `${heroKeyframes(n)}.studio-reel[data-mode="fade"][data-count="${n}"] img{animation:hero-slides-${n} ${n * STEP}s linear infinite}`}</style>}
      {cars.map((c, k) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={c.path} src={photoUrl(c.path)} srcSet={c.variants?.length ? c.variants.map((v) => `${photoUrl(v.path)} ${v.width}w`).join(', ') : undefined}
          sizes={sizes} width={c.width ?? 1800} height={c.height ?? 1200} alt="" data-testid="slot-car"
          loading={eager && k === 0 ? 'eager' : 'lazy'} fetchPriority={eager && k === 0 ? 'high' : 'low'} decoding="async"
          style={n > 1 ? { animationDelay: `${k === 0 ? -FADE : k * STEP - FADE}s` } : { opacity: 1 }} />))}
=======
import { FADE, STEP, heroKeyframes } from '@/features/home/hero-keyframes';

// R50 hotfix 2 (5080). The owner's spec: on the home pages, the heroes and anywhere a sample car is replaced by a real car,
// ONLY the cutout (the car alone, transparent), never the full photo with its background. A section that still has its
// built-in sample photo (the stand-in) shows its plate (the photo without the sample car) with real cars cut out where the
// sample car stood (lib/slot-cars.ts, 3080): the side profile of each studio set, keyed out by the site itself from the same
// render the listing shows (app.site_cutouts, made by the listing worker, 5080). The hero shows its cars in turn (6 seconds a
// car, a 1-second fade, pure CSS; reduced motion: the first car). No cutout yet, or a section photo an Admin replaced in Site
// content: the section photo as it is (the sample car stays). 3701's whole studio photos are gone from these sections.
export function SlotCars({ slot, photo, cutouts, rotate = false, eager = false, sizes = '100vw' }: {
  slot: string; photo: SlotPhoto | null; cutouts: readonly SiteCutout[]; rotate?: boolean; eager?: boolean; sizes?: string;
}) {
  const scene = slotScene(slot, photo, cutouts, { rotate });
  if (!scene) return <SlotPicture p={photo} eager={eager} sizes={sizes} />;
  const { wide, tall } = scene;
  const frame = { '--ww': wide.width, '--wh': wide.height, '--tw': tall.width, '--th': tall.height } as CSSProperties;
  return (
    <span className="slot-cars" data-testid="slot-cars" data-slot={scene.slot}>
      <span className="slot-cars__frame" style={frame}>
        <picture>
          <source media="(min-width: 48rem)" srcSet={wide.plate} width={wide.width} height={wide.height} />
          <img className="slot-cars__plate" src={tall.plate} width={tall.width} height={tall.height} alt={photo?.alt ?? ''} sizes={sizes}
            loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : undefined} decoding="async" />
        </picture>
        {scene.cars.map((cars, i) => {
          const w = carPlace(wide.boxes[i]!), t = carPlace(tall.boxes[i] ?? wide.boxes[i]!);
          const pos = { '--wl': w.left, '--wcw': w.width, '--wb': w.bottom, '--tl': t.left, '--tcw': t.width, '--tb': t.bottom } as CSSProperties;
          const n = cars.length;
          return (
            <span key={i} className="slot-cars__pos" style={pos} aria-hidden="true" data-count={n}>
              {n > 1 && <style>{`${heroKeyframes(n)}.slot-cars__pos[data-count="${n}"] .slot-cars__turn{animation:hero-slides-${n} ${n * STEP}s linear infinite}`}</style>}
              {cars.map((c, k) => (
                <span key={c.path} className="slot-cars__turn" style={n > 1 ? { animationDelay: `${k === 0 ? -FADE : k * STEP - FADE}s` } : { opacity: 1 }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img className={c.mirror ? 'slot-cars__car slot-cars__car--mirror' : 'slot-cars__car'} src={photoUrl(c.path)} width={c.width} height={c.height} alt=""
                    loading={eager && k === 0 ? 'eager' : 'lazy'} fetchPriority={eager && k === 0 ? 'high' : 'low'} decoding="async" data-testid="slot-car" />
                </span>))}
            </span>
          );
        })}
      </span>
      <SlotCredit p={photo} />
>>>>>>> d719ef23572e370c7e414567ade8068ec575d88a
    </span>
  );
}
