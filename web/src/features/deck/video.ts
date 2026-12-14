// REQ-239 (Oct 23 and Oct 25: "a video that goes over the entire deck, right above the deck on the investor page"): where the
// narrated deck video is. .github/workflows/investor-video.yml renders it and uploads it to the PRIVATE bucket investor-media
// (the deck has no public version). The deck page and the app sign short links on the server for each visit.
export const DECK_VIDEO = {
  bucket: 'investor-media',
  dir: 'deck-video',
  files: { hd: 'carmacars-investor-1080p.mp4', sd: 'carmacars-investor-720p.mp4', poster: 'poster.jpg', captions: 'captions.vtt' }
} as const;
export type DeckVideoFile = keyof typeof DECK_VIDEO.files;
export type DeckVideoUrls = Record<DeckVideoFile, string>;
/** How long a signed link lasts: long enough to watch the video more than once in one visit. */
export const DECK_VIDEO_TTL = 6 * 3600;

/** The four signed links, or null when any file is missing (the workflow has not run): no player then, never a broken one. */
export async function deckVideoUrls(sign: (key: string) => Promise<string>): Promise<DeckVideoUrls | null> {
  const keys = Object.keys(DECK_VIDEO.files) as DeckVideoFile[];
  try {
    const urls = await Promise.all(keys.map((k) => sign(`${DECK_VIDEO.dir}/${DECK_VIDEO.files[k]}`)));
    return Object.fromEntries(keys.map((k, i) => [k, urls[i]])) as DeckVideoUrls;
  } catch {
    return null;
  }
}
