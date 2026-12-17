// REQ-011: the picture shown in place of a car photo that is missing or does not load: a clean branded car outline, never the
// browser's broken-image icon. One source for the markup: the portal's CarPhoto (no photo on file) and the page-wide
// fallback in components/Effects.tsx (a photo whose file fails to load) both use it.

/** The car outline, as the inner markup of an svg 320 wide and 120 high (it takes its colour from the text colour). */
export const CAR_OUTLINE_SVG = [
  '<svg viewBox="0 0 320 120" aria-hidden="true" focusable="false" data-car-placeholder="1">',
  '<path d="M30 86h260M52 86c0-14 10-22 24-24l38-6 28-20c6-4 12-6 20-6h46c10 0 18 4 24 10l20 18 28 4c12 2 20 10 20 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
  '<circle cx="96" cy="88" r="13" fill="none" stroke="currentColor" stroke-width="2.2"/><circle cx="236" cy="88" r="13" fill="none" stroke="currentColor" stroke-width="2.2"/>',
  '<path d="M150 56h86" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  '</svg>'
].join('');

/** The selectors of the images that fall back to the outline when their file fails to load. */
export const PHOTO_SELECTOR = '.pu-photo img, .car-card img, .gallery img';

/** Is this image broken (finished loading with nothing to show)? Pure on the image's three facts. */
export const imageBroken = (img: { complete: boolean; naturalWidth: number; currentSrc: string }): boolean => img.complete && img.naturalWidth === 0 && !!img.currentSrc;

/** REQ-011 (owner, Dec 4): a photo whose file fails to load first shows the site's own sample photo (one static file, no
 *  data sent with the page); when that fails too, the car outline. */
export const SAMPLE_FALLBACK = '/sample-photos/sedan.jpg';
export type FallbackStep = 'sample' | 'outline';
export const fallbackStep = (img: { currentSrc?: string; src?: string; dataset?: Record<string, string | undefined> }): FallbackStep =>
  img.dataset?.fallback === 'sample' || (img.currentSrc ?? img.src ?? '').includes('/sample-photos/') ? 'outline' : 'sample';
