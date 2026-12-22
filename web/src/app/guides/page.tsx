import Link from '@/components/Link';
import { GUIDE_TOPIC, HEADS, CRUMB } from '@/features/site-pages/copy';
import { CtaBand, SitePageHead } from '@/components/Blocks';
import { ServicePromo } from '@/features/services/ServicePromo';
import { JsonLd } from '@/components/JsonLd';
import { getArticles } from '@/features/seo/data';
import { breadcrumbLd, type Trail, seoMeta } from '@/features/seo/meta';
import { fill, getTokens, siteUrl } from '@/lib/site';
import '@/styles/seo.css';

// The guides (migration 0061): practical articles for renting a car in Toronto, edited in Admin > Settings > Search.
export const revalidate = 3600;
const trail: Trail = [[CRUMB.home, '/'], [CRUMB['guides']]];

export async function generateMetadata() {
  const t = await getTokens();
  return seoMeta({ title: fill('Car Rental Guides for Toronto | {{brand}}', t), path: '/guides',
    description: fill('Practical guides to renting a car in Toronto: young drivers, 407 ETR tolls, airport pickup, monthly rentals, winter driving and road trips.', t) });
}

export default async function Guides() {
  const [list, t] = await Promise.all([getArticles(), getTokens()]);
  return (
    <div className="p-guides">
      <JsonLd graph={[breadcrumbLd(trail, '/guides'), { '@type': 'ItemList', name: 'Guides', itemListElement: list.map((a, i) => ({ '@type': 'ListItem', position: i + 1, url: siteUrl() + a.path, name: a.title })) }]} />
      <SitePageHead trail={trail} h1={HEADS.guides.h1} lead={HEADS.guides.lead} />
      <section className="section--tight"><div className="wrap">
        <ul className="art-list">{list.map((a) => (
          <li key={a.slug}><Link prefetch={false} href={a.path}>
            {a.topic && <span className="art-kicker">{GUIDE_TOPIC[a.topic] ?? a.topic}</span>}
            <h2>{fill(a.title, t)}</h2>
            <p>{fill(a.summary ?? a.description, t)}</p>
          </Link></li>))}</ul>
      </div></section>
      {/* REQ-076: every offer on every search page */}
      <ServicePromo pageKey="/guides" />
      <CtaBand h="Ready to rent?" p="Pick a car and send a request. No payment until we confirm." />
    </div>
  );
}
