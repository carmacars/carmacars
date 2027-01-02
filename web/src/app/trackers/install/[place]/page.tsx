import { notFound } from 'next/navigation';
import { TRACKER_PLACE as W } from '@/features/site-pages/pages-b';
import { seoMeta } from '@/features/seo/meta';
import { inSearch } from '@/features/seo/scope';
import { metaOr, titleFromPath } from '@/features/seo/meta-fallback';
import { getHub } from '@/features/places/data';
import { KitFacts, KitSection } from '@/features/seo/kit/Kit';
import { TrackerTemplate, loadTracker, trackerFacts } from '@/features/trackers/TrackerPage';
import { everyone, monthlySentence, offer, PriceSentence } from '@/features/trackers/pages';
import { money } from '@/lib/format';
import { siteUrl } from '@/lib/site';

// "GPS tracker install in <place>" (release 48): one page per Ontario place, gated like the other place pages. The place
// comes from the place data of migration 0095 (public.place_hub of the car rental term): a region that is off answers
// 404; a place the place pages do not index is noindex. REQ-1422: a place beyond our reach is in search too, and says so. The page's own facts are the place's:
// how far it is from our location, the nearest places, and the same price and waitlist as everywhere.
export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ place: string }> };

async function load(place: string) {
  if (!/^[a-z0-9-]{2,80}$/.test(place)) notFound();
  const h = await getHub('rental', 'car-rental', place).catch(() => null);
  if (!h?.place) notFound();
  return h;
}

export async function generateMetadata({ params }: Params) {
  const { place } = await params;
  return metaOr(async () => {
    const [x, h] = await Promise.all([trackerFacts(), load(place)]);
    if (!x) return {};
    // the title stays within 70 characters for a long place name
    const where = `${h.place.kind === 'area' || h.place.kind === 'region' ? `the ${h.place.name}${/ (area|region)$/i.test(h.place.name) ? '' : ' region'}` : h.place.name}${h.place.region ? `, ${h.place.region.replace(/^CA-/, '')}` : ''}`;
    const title = [`GPS Tracker and Kill Switch Install in ${where} | ${x.f.brand}`, `GPS Tracker Install in ${where} | ${x.f.brand}`, `GPS Tracker Install in ${h.place.name}`].find((t) => t.length <= 70) ?? `GPS Tracker Install in ${h.place.name}`.slice(0, 70);
    return seoMeta({ title,
      description: `${x.f.name} installed for car owners in ${where}: live GPS, a remote kill switch, door locking and an alarm. ${offer(x.f)}.`.slice(0, 170),
      path: `/trackers/install/${h.place.slug}`, noindex: !(await inSearch(`/trackers/install/${h.place.slug}`, () => h.indexable)) });
  }, { title: titleFromPath(`/trackers/install/${place}`) }, (m) => console.warn('tracker place', m));
}

export default async function Page({ params }: Params) {
  const { place } = await params;
  const [{ f }, h] = await Promise.all([loadTracker(), load(place)]);
  const p = h.place;
  const km = h.delivery.km !== null && h.delivery.km !== undefined ? Math.round(h.delivery.km) : null;
  const near = h.nearby.filter((n) => n.kind === 'city' || n.kind === 'neighbourhood' || n.kind === 'area').slice(0, 12);
  const region = p.region_name ?? 'Ontario';
  const path = `/trackers/install/${p.slug}`;
  const install = f.installCents ? money(f.installCents) : null;
  return (
    <TrackerTemplate path={path} testId="tracker-install-place" city={p.name} facts={f} kicker={W.kicker(p.name)} icon="wrench"
      trail={[['Home', '/'], [f.name, '/trackers'], ['Install near you', '/trackers/install'], [p.name]]}
      h1={W.h1(p.name)}
      answer={W.answer({ brand: f.brand, product: f.name, name: p.name, region, km, price: PriceSentence(f), everyone: everyone(f) })}
      own={W.own(p.name, !!h.delivery.in_reach)}
      faq={W.faq({ name: p.name, reach: !!h.delivery.in_reach, km, install, price: PriceSentence(f), hst: f.hst, available: f.available, launchNote: f.launchNote })}
      lead={['Installed', 'Kill switch', 'Live GPS']}
      places={near.map((n) => ({ href: `/trackers/install/${n.slug}`, label: W.link(n.name) }))} placesTitle={W.near(p.name)}
      extraLd={[{ '@type': 'Service', name: `GPS tracker and kill switch installation in ${p.name}`, serviceType: 'GPS tracker installation', url: siteUrl() + path, provider: { '@id': `${siteUrl()}/#business` },
        areaServed: { '@type': p.kind === 'city' ? 'City' : 'Place', name: p.name, ...(p.lat !== null && p.lng !== null ? { geo: { '@type': 'GeoCoordinates', latitude: p.lat, longitude: p.lng } } : {}) } }]}
      placeNote={<KitSection id="place" kicker={region} h={W.glanceH(p.name)}>
        <KitFacts rows={W.glance({ name: p.name, region, km, reach: !!h.delivery.in_reach, airport: h.airport ? `${h.airport.name}, about ${Math.round(h.airport.km)} km` : null, price: PriceSentence(f), monthly: monthlySentence(f), install })} />
      </KitSection>} />
  );
}
