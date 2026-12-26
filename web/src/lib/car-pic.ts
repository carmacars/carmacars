import type { CarPic } from '@/features/phone/Phone';

/** REQ-1425: one picture of a car: the photo of its card on the website; the side cutout stands in only for a car with no
 *  photo, so a list never mixes the two. The app needs a full address, so the site's own drawings get the site's. */
export function onePic(cut: string | null, photo: string | null, site: string): CarPic | null {
  if (!cut && !photo) return null;
  return { cut: photo ? null : cut, photo: photo ? new URL(photo, site).href : null, big: cut };
}
/** The picture of a car shown large (a page's top, the first thing to do). An app before 1.0.39 gives it a low, wide frame that
 *  cuts a photo at the wheels, so it gets the cutout as before; from 1.0.39 the photo leads (ui/look.tsx CarStage). */
export const bigPic = <P extends CarPic | null | undefined>(p: P): P => (p ? { ...p, cut: p.big ?? p.cut } : p);
