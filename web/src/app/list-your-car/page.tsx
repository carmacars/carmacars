import Link from '@/components/Link';
import { ServicePromo } from '@/features/services/ServicePromo';
import { KitSticky } from '@/features/seo/kit/Kit';
import { Crumbs } from '@/components/Crumbs';
import { OWNERS, OWNER_FACTS, OWNER_MODES, OWNER_MONEY, OWNER_STEPS, CRUMB } from '@/features/site-pages/copy';
import { EarningsCalculator } from '@/features/owner/EarningsCalculator';
import type { CalcData } from '@/features/owner/earnings';
import { rpc } from '@/lib/db/repo';
import { Faq } from '@/components/Faq';
import { JsonLd } from '@/components/JsonLd';
import { SlotCars } from '@/components/SlotCars';
import { OwnerForm } from '@/features/forms/OwnerForm';
import { breadcrumbLd, faqLd, type Trail, seoMeta } from '@/features/seo/meta';
import { faqItems, fill, getCutouts, getFacts, getSettings, getTokens, slotPhoto } from '@/lib/site';

export const revalidate = 3600;
const trail: Trail = [[CRUMB.home, '/'], [CRUMB['list-your-car']]];

export async function generateMetadata() {
  const t = await getTokens();
  return seoMeta({ title: fill('List your car with {{brand}} | Owner program, {{city}}', t), path: '/list-your-car',
    description: fill('Enrol your car on the {{brand}} rental fleet in {{city}}. We handle renters, insurance on our fleet policy and handovers. Paid on the {{payoutDay}} of each month. No minimum term.', t) });
}

export default async function Owners() {
  const [s, f, t, faq0, hero, calc] = await Promise.all([getSettings(), getFacts(), getTokens(), faqItems('owners.faq'), slotPhoto('owners.hero'),
    // 0354: the earnings calculator's numbers, with the page (cached with it; the browser does the maths)
    (rpc('owner_calc_data', {}) as unknown as Promise<CalcData | null>).catch(() => null)]);
  const F = (x: string) => fill(x, t);
  const faq = faq0.map((q) => ({ question: F(q.question), answer: F(q.answer) }));
  return (
    <div className="p-owners">
      <JsonLd graph={[breadcrumbLd(trail, '/list-your-car'), faqLd(faq)]} />
      <section className="band band--hero on-dark">
        <div className="band__media photo fx-drift"><SlotCars slot="owners.hero" photo={hero} cutouts={await getCutouts()} eager /></div>
        <div className="wrap band__inner"><div className="band__copy stack">
          <Crumbs trail={trail} />
          <p className="eyebrow">Owner program, {s.city}</p>
          <h1 className="d1">{OWNERS.h1}</h1>
          <p className="lead">{F(OWNERS.lead)}</p>
          <p className="row"><Link className="btn btn--primary btn--lg" href="/list-your-car/apply">Apply to list your car</Link><a className="btn btn--ghost btn--lg" href="#apply">Ask us first</a></p>
          <p className="small"><Link className="link" href="/list-your-car/apply?route=fleet" data-testid="lyc-fleet">A corporation with a fleet? Lease your cars to us as a fleet supplier</Link></p>
        </div></div>
      </section>
      <section className="facts on-dark" aria-label="Owner program at a glance"><div className="wrap"><dl className="facts__list">
        {OWNER_FACTS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{F(v)}</dd></div>)}
      </dl></div></section>
      <div className="section wrap" id="earnings"><EarningsCalculator data={calc} /></div>
      <section className="section" id="how" aria-labelledby="oh-how">
        <div className="wrap grid">
          <div className="c-5"><div className="how__sticky stack"><h2 className="d1" id="oh-how">{OWNERS.howH}</h2><p className="lead">{OWNERS.howLead}</p></div></div>
          <div className="c-7 how__steps"><span className="how__line fx-grow-y" aria-hidden="true"></span>
            <ol className="seq">
              {OWNER_STEPS.map(([h, b]) => <li key={h}><div><h3>{h}</h3><p>{F(b)}</p></div></li>)}
            </ol>
          </div>
        </div>
      </section>
      <section className="section on-grey" aria-labelledby="oh-modes">
        <div className="wrap stack-lg">
          <h2 className="d2" id="oh-modes">{OWNERS.modesH}</h2>
          <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="oh-modes">
            <table className="data modes">
              <thead><tr><td></td>{OWNER_MODES.head.map((h) => <th scope="col" key={h}>{h}</th>)}</tr></thead>
              <tbody>
                {OWNER_MODES.rows.map(([k, ...v]) => <tr key={k}><th scope="row">{F(k)}</th>{v.map((x, i) => <td key={i} data-label={OWNER_MODES.head[i]}>{F(x)}</td>)}</tr>)}
              </tbody>
            </table>
          </div>
        </div>
      </section>
      <section className="section" aria-labelledby="oh-money">
        <div className="wrap grid">
          <div className="c-6 stack-lg">
            <h2 className="d2" id="oh-money">{OWNERS.moneyH}</h2>
            <table className="spec"><tbody>
              {OWNER_MONEY.map(([k, v]) => <tr key={k}><th scope="row">{F(k)}</th><td>{F(v)}</td></tr>)}
            </tbody></table>
          </div>
          <div className="c-5 s-8 stack-lg">
            <h2 className="d2">{OWNERS.costH}</h2>
            <p className="lead">{OWNERS.costLead}</p>
            <ul className="ticks">{OWNERS.costTicks.map((x) => <li key={x}>{x}</li>)}</ul>
            <p><a className="btn" href="#apply">Apply and book the call</a></p>
          </div>
        </div>
      </section>
      <section className="section on-dark" id="apply" aria-labelledby="oh-apply">
        <div className="wrap grid">
          <div className="c-5 stack"><h2 className="d1" id="oh-apply">{OWNERS.applyH}</h2><p className="lead muted">{F(OWNERS.applyLead)}</p></div>
          <div className="c-6 s-7"><OwnerForm ownersEmail={f.email_aliases.owners ?? s.owners_email ?? undefined} ownerReply={t.ownerReply!} /></div>
        </div>
      </section>
      <section className="section" aria-labelledby="oh-faq">
        <div className="wrap grid"><div className="c-4"><h2 className="d2" id="oh-faq">Owner questions</h2></div><div className="c-8"><Faq items={faq} compact /></div></div>
      </section>
      {/* r48: the other services (the tracker first), and the phone's sticky action */}
      <ServicePromo exclude="owner" pageKey="/list-your-car" />
      <KitSticky title={OWNERS.sticky[0]} sub={OWNERS.sticky[1]} cta={OWNERS.sticky[2]} href="/list-your-car/apply" />
    </div>
  );
}
