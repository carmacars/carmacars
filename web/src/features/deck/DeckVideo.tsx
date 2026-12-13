import type { DeckVideoUrls } from './video';
import { DECK_PAGE } from '@/features/app-words/investor';

/** REQ-239: the narrated deck, right above the slides. Nothing when the video is not uploaded yet. */
export function DeckVideo({ v }: { v: DeckVideoUrls | null }) {
  if (!v) return null;
  return (
    <section className="dk-video" aria-labelledby="dk-video-h" data-testid="deck-video">
      <div className="dk-video__head"><h2 className="d4" id="dk-video-h">{DECK_PAGE.video}</h2></div>
      <div className="dk-video__frame">
        <video controls playsInline preload="metadata" poster={v.poster} aria-label={DECK_PAGE.videoLabel}>
          <source src={v.hd} type="video/mp4" media="(min-width: 768px)" />
          <source src={v.sd} type="video/mp4" />
          <track kind="captions" src={v.captions} srcLang="en" label="English" default />
        </video>
      </div>
    </section>
  );
}
