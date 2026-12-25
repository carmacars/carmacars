import Link from '@/components/Link';
import { Affiliate } from '@/features/coverage/Affiliate';
import { CtaBand, SitePageHead } from '@/components/Blocks';
import { JsonLd } from '@/components/JsonLd';
import { breadcrumbLd, type Trail, seoMeta } from '@/features/seo/meta';
import { money } from '@/lib/format';
import { onePerModel } from '@/features/vin/car-identity';
import { fill, getFacts, getFleet, getSettings, getTokens, listItems } from '@/lib/site';
import { REQ_PAGE as R, REQ_COVERAGE, REQ_DEPOSIT, REQ_DRIVERS, REQ_FEES as fees, REQ_RULES, CRUMB } from '@/features/site-pages/copy';


export const revalidate = 3600;
const trail: Trail = [[CRUMB.home, '/'], [CRUMB['requirements']]];
type Row = { label: string; text: string };

export async function generateMetadata() {
  const t = await getTokens();
  return seoMeta({ title: fill('Rental requirements and coverage | {{brand}}, {{city}}', t), path: '/requirements',
    description: fill('Who can rent from {{brand}}: age {{minAge}} and up with an Ontario {{licence}} licence. Three coverage options, deposits from {{depMin}} before pickup, and every fee.', t) });
}

export default async function Requirements() {
  const [s, f, t, fleet, rows] = await Promise.all([getSettings(), getFacts(), getTokens(), getFleet(), listItems<Row>('home.requirements')]);
  const F = (x: string) => fill(x, t);
  const tel = s.roadside_phone ? <a className="link" href={`tel:${s.roadside_phone}`}>{s.roadside_phone_display}</a> : null;
  return (
    <div className="p-req">
      <JsonLd graph={[breadcrumbLd(trail, '/requirements')]} />
      <SitePageHead trail={trail} h1={R.h1} lead={R.lead} />
      <nav className="car-nav" aria-label="On this page"><div className="wrap"><ul>
        {R.nav.map(([id, l]) => <li key={id}><a href={`#${id}`}>{l}</a></li>)}
      </ul></div></nav>
      <section className="section" id="drivers" aria-labelledby="rq-d">
        <div className="wrap grid">
          <div className="c-4"><h2 className="d2" id="rq-d">Drivers</h2></div>
          <div className="c-8 stack-lg">
            <table className="spec"><tbody>
              {rows.slice(0, 3).map((r) => <tr key={r.label}><th scope="row">{r.label}</th><td>{F(r.text)}</td></tr>)}
              {REQ_DRIVERS.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{F(v)}</td></tr>)}
            </tbody></table>
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Young driver fees">
              <table className="data data--min"><caption>{R.youngCaption}</caption>
                <thead><tr><th scope="col">{R.youngHead[0]}</th><th scope="col">{R.youngHead[1]}</th><th scope="col" className="r">{R.youngHead[2]}</th><th scope="col" className="r">{R.youngHead[3]}</th></tr></thead>
                <tbody>
                  <tr><th scope="row">{t.youngA}</th><td data-label={R.youngHead[1]}>{R.anyCar}</td><td className="r" data-label={R.youngHead[2]}>{t.ydA}</td><td className="r" data-label={R.youngHead[3]}>{R.noMax}</td></tr>
                  <tr><th scope="row">{t.youngB}</th><td data-label={R.youngHead[1]}>{R.anyCar}</td><td className="r" data-label={R.youngHead[2]}>{t.ydB}</td><td className="r" data-label={R.youngHead[3]}>{R.noMax}</td></tr>
                  <tr><th scope="row">{t.fullAge} {R.andOver}</th><td data-label={R.youngHead[1]}>{R.anyCar}</td><td className="r" data-label={R.youngHead[2]}>{R.none}</td><td className="r" data-label={R.youngHead[3]}>{R.none}</td></tr>
                </tbody>
              </table>
            </div>
            <p className="small muted">{R.youngNote}</p>
          </div>
        </div>
      </section>
      <section className="section on-grey" id="coverage" aria-labelledby="rq-c">
        <div className="wrap grid">
          <div className="c-4 stack"><h2 className="d2" id="rq-c">{R.coverH}</h2><p className="muted">{R.coverLead}</p></div>
          <div className="c-8 stack-lg">
            <div className="alert alert--ok"><span className="alert__title">{R.includedH}</span><span>{R.included[0]}{tel ? <>{R.included[1]}{tel}</> : ''}{R.included[2]}</span></div>
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Coverage options compared">
              <table className="data cov-table"><thead><tr>{R.coverHead.map((h) => <th scope="col" key={h}>{h}</th>)}</tr></thead><tbody>
                {REQ_COVERAGE.map(([o, what, need, check], i) => (
                  <tr key={o}><th scope="row">{i === 0 ? <Link className="link" href="/car-rental/opcf-27">{o}</Link> : o}</th>
                    <td data-label={R.coverHead[1]}>{F(what)}{i === 1 && <> <Link className="link" href="/credit-card-rental-coverage">{R.whichCards}</Link></>}</td><td data-label={R.coverHead[2]}>{need}</td><td data-label={R.coverHead[3]}>{check}</td></tr>))}
              </tbody></table>
            </div>
            <p className="small measure">{R.cardLimit[0]}<Link className="link" href="/credit-card-rental-coverage">{R.cardLimit[1]}</Link>{R.cardLimit[2]}</p>
            <p className="small muted measure">{F(R.yourJob)}</p>
            <Affiliate placement="requirements" />
          </div>
        </div>
      </section>
      <section className="section" id="damage" aria-labelledby="rq-dm">
        <div className="wrap grid">
          <div className="c-4"><h2 className="d2" id="rq-dm">{R.damageH}</h2></div>
          <div className="c-8 stack-lg">
            <div className="twofacts">
              {R.damage.map(([n, h, p]) => <div key={h}><p className="twofacts__n">{F(n)}</p><h3>{h}</h3><p className="muted small">{F(p)}</p></div>)}
            </div>
            <p className="measure">{R.damageNote}</p>
            <h3 className="d4">{R.accidentH}</h3>
            <ol className="ticks ticks--n">
              <li>{R.accident[0]}</li>
              <li>{R.accident[1][0]}{tel ? <>, {tel},</> : ''}{F(R.accident[1][1])}</li>
              <li>{R.accident[2]}</li>
              <li>{F(R.accident[3])}</li>
            </ol>
          </div>
        </div>
      </section>
      <section className="section on-grey" id="deposit" aria-labelledby="rq-dp">
        <div className="wrap grid">
          <div className="c-4"><h2 className="d2" id="rq-dp">{R.depositH}</h2></div>
          <div className="c-8 stack-lg">
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Deposit by car">
              <table className="data"><thead><tr><th scope="col" className="r">{R.depositHead[0]}</th><th scope="col">{R.depositHead[1]}</th></tr></thead><tbody>
                {f.deposit_tiers_cents.map((tier) => {
                  const cars = onePerModel(fleet.filter((c) => c.deposit_cents === tier));
                  return <tr key={tier}><td className="r num">{money(tier)}</td><td>{cars.length ? cars.map((c, i) => <span key={c.slug}>{i > 0 && ', '}<Link className="link" href={`/cars/${c.slug}`}>{c.make} {c.model}</Link></span>) : R.noneNow}</td></tr>;
                })}
              </tbody></table>
            </div>
            <table className="spec"><tbody>
              {REQ_DEPOSIT.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{F(v)}</td></tr>)}
            </tbody></table>
          </div>
        </div>
      </section>
      <section className="section" id="fees" aria-labelledby="rq-f">
        <div className="wrap grid">
          <div className="c-4 stack"><h2 className="d2" id="rq-f">{R.feesH}</h2><p className="muted">{R.feesLead}</p></div>
          <div className="c-8"><div className="table-scroll" tabIndex={0} role="region" aria-label="Schedule of fees">
            <table className="data"><thead><tr><th scope="col">{R.feesHead[0]}</th><th scope="col">{R.feesHead[1]}</th><th scope="col" className="r">{R.feesHead[2]}</th></tr></thead>
              <tbody>{fees.map(([a, b, c], i) => <tr key={i}><th scope="row">{a}</th><td data-label={R.feesHead[1]}>{F(b)}</td><td className="r" data-label={R.feesHead[2]}>{F(c)}</td></tr>)}</tbody></table>
          </div></div>
        </div>
      </section>
      <section className="section on-dark" id="rules" aria-labelledby="rq-r">
        <div className="wrap grid">
          <div className="c-4"><h2 className="d2" id="rq-r">{R.rulesH}</h2></div>
          <div className="c-8"><table className="spec"><tbody>
            {REQ_RULES.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{F(v)}</td></tr>)}
          </tbody></table></div>
        </div>
      </section>
      <CtaBand h={R.ctaH} p={R.ctaP} />
    </div>
  );
}
