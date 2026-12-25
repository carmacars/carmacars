import { publicEnv } from './public-env';
// Address of a file in the public photo bucket (NEXT_PUBLIC_VEHICLE_PHOTOS_URL).
// A built-in sample photo (migration 0054) is a static asset of the site itself: /sample-photos/<body type>.jpg; so is an
// add-on's studio illustration (0079): /addon-photos/<code>.svg.
export const photoUrl = (path: string) => (/^https?:\/\//.test(path) || path.startsWith('/sample-photos/') || path.startsWith('/addon-photos/') || path.startsWith('/studio/') ? path : `${publicEnv.photosUrl}/${path.replace(/^\//, '')}`);

import { photoSrcSetWith } from './photo-sizes';
import { fitSrc, fitSrcSet, ownSrcSet } from './photo-fit';
// REQ-1059: a stored photo with no smaller copies of its own (partner photos) is drawn from the server's copies at card widths
// REQ-318: one with copies of its own is drawn from the same route at card widths (WebP)
export const photoSrcSet = (p: Parameters<typeof photoSrcSetWith>[0] & { alt?: string | null }) => { const own = photoSrcSetWith(p, photoUrl); return own ? ownSrcSet(p) ?? own : fitSrcSet(p.path, p.alt); };
/** REQ-1333: the one public address of a photo (src, structured data, sitemap): the small named WebP of a stored photo, else the file itself. */
export const photoSrc = (p: { path: string; width?: number | null; alt?: string | null }) => fitSrc(p) ?? photoUrl(p.path);
