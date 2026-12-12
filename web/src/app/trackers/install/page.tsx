import Link from '@/components/Link';
import { TRACKER_PRODUCT as W } from '@/features/site-pages/pages-b';
import { seoMeta } from '@/features/seo/meta';
import { metaOr } from '@/features/seo/meta-fallback';
import { TrackerTemplate, loadTracker, trackerFacts } from '@/features/trackers/TrackerPage';
import { getInstallPlaces } from '@/features/tracker-product/data';
import { installSentence, productFaq } from '@/features/trackers/pages';
import { money } from '@/lib/format';

// "GPS tracker install near me" (release 48): how the install goes and the Ontario cities with their own page.
export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  return metaOr(async () => {
    const x = await trackerFacts();
    if (!x) return {};
    return seoMeta({ title: `GPS Tracker and Kill Switch Installation in Ontario | ${x.f.brand}`,
      description: `${x.f.brand} installs the ${x.f.name} out of sight and checks that it works. ${installSentence(x.f).replace(/^./, (c) => c.toUpperCase())}. Find your city.`.slice(0, 160), path: '/trackers/install' });
  }, { title: 'GPS tracker installation' }, (m) => console.warn('tracker install', m));
}

export default async function Page() {
  const { f } = await loadTracker();
  const places = await getInstallPlaces(120);
  return (
    <TrackerTemplate path="/trackers/install" testId="tracker-install-hub" trail={[['Home', '/'], [f.name, '/trackers'], ['Install near you']]} kicker={W.installKicker} icon="wrench" facts={f}
      h1={W.installH1} answer={W.installAnswer(f.brand, f.name, f.city, f.installCents ? money(f.installCents) : null)} own={W.installOwn}
      faq={productFaq(f).filter((q) => /install|today|car\?|much/i.test(q.question))} lead={[...W.installLead]}
      places={places.map((p) => ({ href: `/trackers/install/${p.slug}`, label: `Tracker install in ${p.name}` }))} placesTitle={W.installPlaces}
      placeNote={places.length === 0 ? <p className="small muted">{W.installNone} <Link prefetch={false} className="link" href="/contact">Contact us</Link></p> : undefined} />
  );
}
