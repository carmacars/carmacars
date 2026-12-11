import Link from '@/components/Link';
import { ServicePromo } from '@/features/services/ServicePromo';
import { KitSticky } from '@/features/seo/kit/Kit';
import { Crumbs } from '@/components/Crumbs';
import { DELIVERY, DELIVERY_RULES, DELIVERY_STEPS } from '@/features/site-pages/copy';
import { AnswerBlock } from '@/components/AnswerBlock';
import { CtaBand } from '@/components/Blocks';
import { JsonLd } from '@/components/JsonLd';
import { SlotCars } from '@/components/SlotCars';
import { breadcrumbLd, type Trail, seoMeta } from '@/features/seo/meta';
import { money } from '@/lib/format';
import { deliveryFrom, fill, getCutouts, getFacts, getFleet, getSettings, getTokens, slotPhoto } from '@/lib/site';

export const revalidate = 3600;
const trail: Trail = [['Home', '/'], ['Delivery']];

export async function generateMetadata() {
  const t = await getTokens();
  return seoMeta({ title: fill('Car rental delivery in {{city}} | {{brand}}', t), path: '/delivery',
    description: fill('{{brand}} delivers rental cars anywhere, including your home, office, hotel and {{city}} airports, and picks them up at the end. From {{delMin}} each way plus distance.', t) });
}

export default async function Delivery() {
  const [t, fleet, hero, s, facts] = await Promise.all([getTokens(), getFleet(), slotPhoto('delivery.hero'), getSettings(), getFacts()]);
  // the real cars' delivery fees and the day one last changed (sample cars never price anything)
  const real = fleet.filter((c) => !c.is_sample);
  // R23: never below the delivery minimum of Program settings (a car with no fee of its own showed "from $0")
  // a $0 minimum means no delivery price is set yet: the page then says nothing about a price, never "from $0"
  const delMin = real.length ? Math.min(...real.map((c) => deliveryFrom(c.delivery_fee_cents, facts.delivery_min_cents))) : 0;
  const delFrom = delMin > 0 ? delMin : null;
  const updated = real.map((c) => c.updated_at ?? '').filter(Boolean).sort().pop() ?? null;
  const F = (x: string) => fill(x, t);
  const fee = (c: { delivery_fee_cents: number }) => deliveryFrom(c.delivery_fee_cents, facts.delivery_min_cents);
  const groups = [...new Set(fleet.map(fee))].sort((a, b) => a - b);
  return (
    <div className="p-delivery">
      <JsonLd graph={[breadcrumbLd(trail, '/delivery')]} />
      <section className="band band--hero on-dark">
        <div className="band__media photo fx-drift"><SlotCars slot="delivery.hero" photo={hero} cutouts={await getCutouts()} eager /></div>
        <div className="wrap band__inner"><div className="band__copy stack">
          <Crumbs trail={trail} />
          <h1 className="d1">{DELIVERY.h1}</h1>
          <p className="lead">{F(DELIVERY.lead)}</p>
          <p><Link className="btn btn--primary btn--lg" href="/cars?mode=delivery">Find a car for delivery</Link></p>
        </div></div>
      </section>
      <AnswerBlock lead={F(`{{brand}} delivers rental cars anywhere in {{deliveryArea}}: homes, offices, hotels and {{airports}}, day or night, and can collect the car at the end.${delFrom !== null ? ` Delivery costs from ${money(delFrom)} each way plus the distance.` : ''} Choose delivery when you send a request; you pay nothing until we confirm.`)}
        rows={[...(delFrom !== null ? [['Delivery from', `${money(delFrom)} each way, plus distance`] as [string, string]] : []), ['Where', F('{{deliveryArea}}, and {{airports}}')], ['When', 'Any time, day or night'],
          ['How to book', 'Pick a car, choose delivery and type the address. We price the distance in your offer.'], ...(s.phone_display ? [['Phone', s.phone_display] as [string, string]] : [])]}
        updated={updated} />
      <section className="section" aria-labelledby="dl-how">
        <div className="wrap grid">
          <div className="c-5"><div className="how__sticky stack"><h2 className="d1" id="dl-how">{DELIVERY.howH}</h2><p className="lead">{DELIVERY.howLead}</p></div></div>
          <div className="c-7 how__steps"><span className="how__line fx-grow-y" aria-hidden="true"></span>
            <ol className="seq">
              {DELIVERY_STEPS.map(([h, b]) => <li key={h}><div><h3>{h}</h3><p>{F(b)}</p></div></li>)}
            </ol>
          </div>
        </div>
      </section>
      <section className="section on-grey" aria-labelledby="dl-fee">
        <div className="wrap grid">
          <div className="c-4 stack"><h2 className="d2" id="dl-fee">{DELIVERY.feeH}</h2><p className="muted">{DELIVERY.feeLead}</p></div>
          <div className="c-8 stack-lg">
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Delivery fee by car">
              <table className="data"><thead><tr><th scope="col">Each way, plus distance</th><th scope="col">Cars</th></tr></thead><tbody>
                {groups.map((g) => <tr key={g}><td className="num strong">{money(g)}</td><td>{fleet.filter((c) => fee(c) === g).map((c, i) => <span key={c.slug}>{i > 0 && ', '}<Link className="link" href={`/cars/${c.slug}`}>{c.make} {c.model}</Link></span>)}</td></tr>)}
              </tbody></table>
            </div>
            <table className="spec"><tbody>
              {DELIVERY_RULES.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{F(v)}</td></tr>)}
            </tbody></table>
          </div>
        </div>
      </section>
      <CtaBand h="Delivery is one tick in the request." p="Pick the car first. The delivery fee is on its page." />
      {/* r48: the other services, and the phone's sticky action */}
      <ServicePromo exclude="delivery" pageKey="/delivery" />
      <KitSticky title="Delivered to your door" sub="Pick the car first" cta="Find a car" href="/cars" />
    </div>
  );
}
