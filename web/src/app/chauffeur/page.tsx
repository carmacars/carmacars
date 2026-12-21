import Link from '@/components/Link';
import { CHAUFFEUR as W } from '@/features/site-pages/pages-b';
import { ServicePromo } from '@/features/services/ServicePromo';
import { KitSticky } from '@/features/seo/kit/Kit';
import { AnswerBlock } from '@/components/AnswerBlock';
import { SitePageHead } from '@/components/Blocks';
import { JsonLd } from '@/components/JsonLd';
import type { ChauffeurServices } from '@/features/chauffeur/schema';
import { breadcrumbLd, type Trail, seoMeta } from '@/features/seo/meta';
import { rpc } from '@/lib/db/repo';
import { money } from '@/lib/format';
import { fill, getSettings, getTokens, siteUrl } from '@/lib/site';

export const revalidate = 3600;
const trail: Trail = [['Home', '/'], ['Chauffeur service']];
const load = async () => (await rpc('chauffeur_services', {})) as unknown as ChauffeurServices;

export async function generateMetadata() {
  const [t, c] = await Promise.all([getTokens(), load()]);
  const low = Math.min(...c.vehicles.map((v) => v.rate_3plus_cents));
  return seoMeta({ title: fill('Chauffeur service in {{city}}, by the hour | {{brand}}', t), path: '/chauffeur',
    description: fill(`A professional driver and a luxury car or van by the hour in {{city}}: Rolls-Royce, Maybach, Escalade. From ${money(Number.isFinite(low) ? low : 0)} an hour, 2 hours minimum.`, t) });
}

// The chauffeur service (migration 0093): every vehicle with its hourly rates (2 hours, and 3 hours or more), the
// rentals a vehicle also is, and the request form. JSON-LD: the Service with one Offer per vehicle.
export default async function Chauffeur() {
  const [s, t, c] = await Promise.all([getSettings(), getTokens(), load()]);
  const url = `${siteUrl()}/chauffeur`;
  const ld = {
    '@type': 'Service', '@id': `${url}#service`, name: 'Chauffeur service', serviceType: 'Chauffeur service', url,
    description: fill('A professional driver and a luxury car or van by the hour in {{city}} and the area, 2 hours minimum.', t),
    provider: { '@id': `${siteUrl()}/#business` }, areaServed: { '@type': 'City', name: s.city },
    offers: c.vehicles.map((v) => ({
      '@type': 'Offer', name: v.name, url: `${siteUrl()}/chauffeur/request?vehicle=${v.slug}`, priceCurrency: 'CAD', price: (v.rate_3plus_cents / 100).toFixed(2),
      priceSpecification: [
        { '@type': 'UnitPriceSpecification', price: (v.rate_2h_cents / 100).toFixed(2), priceCurrency: 'CAD', unitCode: 'HUR', unitText: 'per hour, 2 hours', referenceQuantity: { '@type': 'QuantitativeValue', value: 2, unitCode: 'HUR' }, valueAddedTaxIncluded: false },
        { '@type': 'UnitPriceSpecification', price: (v.rate_3plus_cents / 100).toFixed(2), priceCurrency: 'CAD', unitCode: 'HUR', unitText: 'per hour, 3 hours or more', valueAddedTaxIncluded: false }
      ],
      eligibleQuantity: { '@type': 'QuantitativeValue', minValue: 2, unitCode: 'HUR' }
    }))
  };
  return (
    <div className="p-chauffeur" data-page="chauffeur">
      <JsonLd graph={[breadcrumbLd(trail, '/chauffeur'), ld]} />
      <SitePageHead trail={trail} h1={W.h1} lead={fill(W.lead, t)} />
      {c.vehicles.length > 0 && (() => {
        const low = Math.min(...c.vehicles.map((v) => v.rate_3plus_cents));
        return <AnswerBlock lead={W.answer(s.brand_name, s.city, money(low), c.min_hours, s.phone_display)}
          rows={[...W.rows(c.vehicles.map((v) => `${v.name} (up to ${v.passengers})`).join(', '), money(low), c.min_hours), ...(s.phone_display ? [['Phone', s.phone_display] as [string, string]] : [])]} />;
      })()}
      <section className="section" aria-labelledby="ch-list">
        <div className="wrap stack-lg">
          <div className="section-head"><h2 className="d2" id="ch-list">{W.listH}</h2>
            <Link className="btn btn--primary" href="/chauffeur/request">{W.request}</Link></div>
          <ul className="ch-grid" data-testid="chauffeur-vehicles">
            {c.vehicles.map((v) => (
              <li key={v.id} className="ch-card" data-testid={`chauffeur-${v.slug}`}>
                <h3 className="d4">{v.name}</h3>
                <p className="small muted">{W.passengers(v.passengers, v.kind === 'chauffeur_rental' && v.rentals.some((r) => r.path))}</p>
                <table className="spec spec--num"><tbody>
                  <tr><th scope="row">{W.rate2}</th><td><span className="num">{money(v.rate_2h_cents)}</span> {W.anHour}</td></tr>
                  <tr><th scope="row">{W.rate3}</th><td><span className="num">{money(v.rate_3plus_cents)}</span> {W.anHour}</td></tr>
                </tbody></table>
                {v.rentals.some((r) => r.path) && <p className="small">{W.driveIt}{v.rentals.filter((r) => r.path).map((r, i) => <span key={r.vehicle_id}>{i ? ', ' : ''}<Link className="link" href={r.path!}>{r.name}</Link></span>)}</p>}
                <p><Link className="btn btn--ghost btn--sm" href={`/chauffeur/request?vehicle=${v.slug}`} aria-label={`Request the ${v.name} with a chauffeur`}>{W.requestThis}</Link></p>
              </li>))}
          </ul>
          <p className="small muted measure">{W.fine}</p>
        </div>
      </section>
      <section className="section on-grey" aria-labelledby="ch-how">
        <div className="wrap grid">
          <div className="c-5"><h2 className="d2" id="ch-how">{W.howH}</h2></div>
          <div className="c-7"><ol className="seq">
            {W.steps.map(([h, p]) => <li key={h}><div><h3>{h}</h3><p>{p}</p></div></li>)}
          </ol>
          <p><Link className="btn btn--primary btn--lg" href="/chauffeur/request">{W.request}</Link></p></div>
        </div>
      </section>
      {/* r48: the other services, and the phone's sticky action */}
      <ServicePromo exclude="chauffeur" pageKey="/chauffeur" />
      <KitSticky title="Chauffeur by the hour" sub="A person confirms every request" cta="Request a chauffeur" href="/chauffeur/request" />
    </div>
  );
}
