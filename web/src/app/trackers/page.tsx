import { seoMeta } from '@/features/seo/meta';
import { TRACKER_PRODUCT as W } from '@/features/site-pages/pages-b';
import { metaOr } from '@/features/seo/meta-fallback';
import { TrackerTemplate, installLinks, loadTracker, trackerFacts } from '@/features/trackers/TrackerPage';
import { offer, productAnswer, productFaq } from '@/features/trackers/pages';

// The GPS tracker and kill switch product page (release 48, migration 3231; it replaces /gps-tracker, which answers 308
// here). Everything from Program settings; switched off: 404. Rendered on demand and kept in the edge copy a day
// (src/lib/edge/page-cache.ts PROGRAMMATIC).
export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  return metaOr(async () => {
    const x = await trackerFacts();
    if (!x) return {};
    return seoMeta({ title: `GPS Tracker and Kill Switch for Cars in ${x.f.city} | ${x.f.brand}`,
      description: `${x.f.name}: live GPS, a remote kill switch (starter interrupt), door locking and an alarm from your phone. ${offer(x.f)}.`.slice(0, 170), path: '/trackers' });
  }, { title: 'GPS tracker and kill switch' }, (m) => console.warn('trackers', m));
}

export default async function Page() {
  const { f } = await loadTracker();
  return (
    <TrackerTemplate path="/trackers" testId="trackers" trail={[['Home', '/'], [f.name]]} kicker={W.kicker} icon="pin" facts={f}
      h1={W.h1} answer={productAnswer(f)} faq={productFaq(f)} lead={[...W.lead]} own={W.own} compare={W.compare(f.name, f.brand)}
      places={await installLinks(24)} placesTitle={W.placesTitle} />
  );
}
