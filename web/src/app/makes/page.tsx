import Link from '@/components/Link';
import { MAKES } from '@/features/site-pages/seo-copy';
import { SitePageHead } from '@/components/Blocks';
import { ServicePromo } from '@/features/services/ServicePromo';
import { JsonLd } from '@/components/JsonLd';
import { breadcrumbLd, seoMeta, type Trail } from '@/features/seo/meta';
import { rpc } from '@/lib/db/repo';

// Every make with every model (migration 0115): a model page is two clicks from the home page (footer Browse, this
// page), its years three and their trims four. Plain links; one read of the catalog's makes and models.
export const dynamic = 'force-dynamic';
type Make = { slug: string; name: string; models: Array<{ slug: string; name: string }> };
const trail: Trail = [['Home', '/'], ['Makes and models']];

export async function generateMetadata() {
  return seoMeta({ title: 'Every Make and Model | CarmaCars', path: '/makes',
    description: 'Every car make and model in our catalog: fuel use, dimensions, recalls and complaints by model year, and the cars we rent.' });
}
export default async function Makes() {
  const makes = ((await rpc('vehicle_make_index', {})) ?? []) as unknown as Make[];
  return (
    <div className="p-legal" data-page="make-index">
      <JsonLd graph={[breadcrumbLd(trail, '/makes')]} />
      <SitePageHead trail={trail} h1={MAKES.h1} lead={MAKES.lead} />
      <section className="section"><div className="wrap">
        {makes.length === 0 && <p className="muted">{MAKES.empty}</p>}
        {/* one line per make, its models on a tap: every model stood open and the page was 53,000 px tall on a phone */}
        <div className="faq faq--compact" role="group" aria-label={MAKES.h1.replace(/\n/g, ' ')}>{makes.map((m) => (
          <details key={m.slug}>
            <summary><h2 className="d4" id={`mk-${m.slug}`}>{m.name}</h2></summary>
            <div className="faq__a"><ul className="chips">
              <li><Link prefetch={false} className="chip" href={`/cars/${m.slug}`}><b>All {m.name}</b></Link></li>
              {m.models.map((x) => <li key={x.slug}><Link prefetch={false} className="chip" href={`/cars/${m.slug}/${x.slug}`}>{x.name.startsWith(`${m.name} `) ? x.name : `${m.name} ${x.name}`}</Link></li>)}
            </ul></div>
          </details>
        ))}</div>
      </div></section>
      {/* REQ-076: every offer on every search page */}
      <ServicePromo pageKey="/makes" />
    </div>
  );
}
