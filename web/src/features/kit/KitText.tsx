import { SEO_WORDS as W } from '@/features/site-pages/seo-copy';
import { Ico, type KitIcon } from '@/features/seo/kit/icons';
import type { KitSection } from './index';
import '@/styles/seo-viz.css';

// The kit's sections on a page (docs/changes/2026-10-24-writing-kit.md), no client code. data-kit-source says where the
// words came from (written for the page, or the kit), for the end-to-end tests and the SEO audit.
// REQ-815: drawn as cards (an icon, the heading, the first paragraph; the rest under "Read more", in the page either way),
// under the page's data cards. The block stays one div with no div inside: the SEO audit counts its words up to its </div>.
export const KIT_ICON: Record<string, KitIcon> = {
  intro: 'sparkle', rent: 'key', who: 'users', like: 'star', city: 'pin', spec: 'gauge', time: 'clock', request: 'receipt', cost: 'dollar', bring: 'card',
  after: 'check', how: 'route', car: 'car', why: 'star', trip: 'route', trips: 'route', tips: 'sparkle', tip: 'sparkle', far: 'route', choose: 'check', check: 'check',
  ask: 'phone', while: 'wrench', when: 'calendar', vehicles: 'fleet', reach: 'truck', need: 'card', money: 'dollar', local: 'pin', delivery: 'truck', colour: 'palette',
  close: 'pin', book: 'calendar'
};
export function KitText({ sections, source }: { sections: KitSection[]; source: 'written' | 'kit';
  /** kept for the callers; every page draws the cards */
  look?: 'hub' | 'vehicle' }) {
  if (!sections.length) return null;
  return (
    <div className="kit-text" data-testid="kit-text" data-kit-source={source} data-look="cards">
      {sections.map((s) => {
        const [first, ...rest] = s.paras;
        return (
          <section key={s.id} aria-labelledby={`h-kit-${s.id}`} data-kit-section={s.id}>
            <h2 id={`h-kit-${s.id}`}><Ico name={KIT_ICON[s.id] ?? 'sparkle'} />{s.heading}</h2>
            {first && <p>{first}</p>}
            {rest.length > 0 && <details><summary>{W.readMore}</summary>{rest.map((p, i) => <p key={i}>{p}</p>)}</details>}
          </section>
        );
      })}
    </div>
  );
}
