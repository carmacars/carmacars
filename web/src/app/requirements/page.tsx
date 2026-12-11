import Link from '@/components/Link';
import { Affiliate } from '@/features/coverage/Affiliate';
import { CtaBand, PageHead } from '@/components/Blocks';
import { JsonLd } from '@/components/JsonLd';
import { breadcrumbLd, type Trail, seoMeta } from '@/features/seo/meta';
import { money } from '@/lib/format';
import { fill, getFacts, getFleet, getSettings, getTokens, listItems } from '@/lib/site';
import { REQ_COVERAGE, REQ_DEPOSIT, REQ_DRIVERS, REQ_FEES as fees, REQ_RULES } from '@/features/site-pages/copy';


export const revalidate = 3600;
const trail: Trail = [['Home', '/'], ['Requirements and coverage']];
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
      <PageHead trail={trail} h1="What you need, and how you’re covered." lead="The rules are short. Here they are in full, with the numbers." />
      <nav className="car-nav" aria-label="On this page"><div className="wrap"><ul>
        {[['drivers', 'Drivers'], ['coverage', 'Coverage'], ['damage', 'Damage'], ['deposit', 'Deposit'], ['fees', 'Fees'], ['rules', 'Rules of the road']].map(([id, l]) => <li key={id}><a href={`#${id}`}>{l}</a></li>)}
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
              <table className="data data--min"><caption>Young driver fees, by age at pickup</caption>
                <thead><tr><th scope="col">Age</th><th scope="col">Which cars</th><th scope="col" className="r">Usual fee per day</th><th scope="col" className="r">Most per rental</th></tr></thead>
                <tbody>
                  <tr><td>{t.youngA}</td><td>Any car</td><td className="r">{t.ydA}</td><td className="r">No maximum</td></tr>
                  <tr><td>{t.youngB}</td><td>Any car</td><td className="r">{t.ydB}</td><td className="r">No maximum</td></tr>
                  <tr><td>{t.fullAge} and over</td><td>Any car</td><td className="r">None</td><td className="r">None</td></tr>
                </tbody>
              </table>
            </div>
            <p className="small muted">Some cars set their own young driver fee. It is on the car’s page and in your estimate.</p>
          </div>
        </div>
      </section>
      <section className="section on-grey" id="coverage" aria-labelledby="rq-c">
        <div className="wrap grid">
          <div className="c-4 stack"><h2 className="d2" id="rq-c">Coverage</h2><p className="muted">Liability is included. Damage to the car is on you, so you need one of three options in place before we release it.</p></div>
          <div className="c-8 stack-lg">
            <div className="alert alert--ok"><span className="alert__title">Included in every rate</span><span>Third-party liability coverage at the minimum limits Ontario law requires, and basic 24-hour roadside assistance for mechanical breakdown{tel ? <>: call {tel}</> : ''}. Liability coverage does not cover damage to the rental car or your belongings.</span></div>
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Coverage options compared">
              <table className="data cov-table"><thead><tr><th scope="col">Option</th><th scope="col">What it is</th><th scope="col">What we need from you</th><th scope="col">What we check</th></tr></thead><tbody>
                {REQ_COVERAGE.map(([o, what, need, check], i) => (
                  <tr key={o}><th scope="row">{i === 0 ? <Link className="link" href="/car-rental/opcf-27">{o}</Link> : o}</th>
                    <td>{F(what)}{i === 1 && <> <Link className="link" href="/credit-card-rental-coverage">Which cards include it</Link></>}</td><td>{need}</td><td>{check}</td></tr>))}
              </tbody></table>
            </div>
            <p className="small measure">Most credit cards stop at a car priced $65,000 or $85,000 (MSRP), and some of our cars are priced higher. <Link className="link" href="/credit-card-rental-coverage">Check your card’s limit</Link> before you choose option 2.</p>
            <p className="small muted measure">For options 1 and 2 it is your job to check that the coverage really applies to the car, the rental and every driver. No confirmed option at pickup counts as cancelling at that moment. {s.brand_name} is not an insurer.</p>
            <Affiliate placement="requirements" />
          </div>
        </div>
      </section>
      <section className="section" id="damage" aria-labelledby="rq-dm">
        <div className="wrap grid">
          <div className="c-4"><h2 className="d2" id="rq-dm">If the car is damaged</h2></div>
          <div className="c-8 stack-lg">
            <div className="twofacts">
              <div><p className="twofacts__n">{F('Under {{deductible}}')}</p><h3>billed at cost</h3><p className="muted small">{F('You pay the repair estimate or invoice from our approved shop, plus towing, storage and loss of use if any, and a {{adminOther}} administration fee.')}</p></div>
              <div><p className="twofacts__n">{F('{{deductible}} or more')}</p><h3>you pay the deductible</h3><p className="muted small">{F('We claim on our fleet policy and bill you the {{deductible}} deductible and a {{adminClaim}} administration fee. You then claim that back from your coverage option.')}</p></div>
            </div>
            <p className="measure">You are responsible for damage during your rental whoever is at fault, except mechanical failure you did not cause. The limit above does not apply if the insurer denies the claim because of an unapproved driver, impaired driving, a prohibited use or false information.</p>
            <h3 className="d4">After an accident, theft or vandalism</h3>
            <ol className="ticks ticks--n">
              <li>Call 911 if anyone is hurt. Report to police or a Collision Reporting Centre where the law requires, and always for theft.</li>
              <li>Call our 24-hour line{tel ? <>, {tel},</> : ''} as soon as it is safe, and within {t.callHours} hours.</li>
              <li>Get everyone’s details, take photos, and do not admit fault or settle.</li>
              <li>{F('Send us a written report, your photos and all the keys within {{reportHours}} hours.')}</li>
            </ol>
          </div>
        </div>
      </section>
      <section className="section on-grey" id="deposit" aria-labelledby="rq-dp">
        <div className="wrap grid">
          <div className="c-4"><h2 className="d2" id="rq-dp">Deposit</h2></div>
          <div className="c-8 stack-lg">
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Deposit by car">
              <table className="data"><thead><tr><th scope="col" className="r">Deposit</th><th scope="col">Cars with this deposit</th></tr></thead><tbody>
                {f.deposit_tiers_cents.map((tier) => {
                  const cars = fleet.filter((c) => c.deposit_cents === tier);
                  return <tr key={tier}><td className="r num">{money(tier)}</td><td>{cars.length ? cars.map((c, i) => <span key={c.slug}>{i > 0 && ', '}<Link className="link" href={`/cars/${c.slug}`}>{c.make} {c.model}</Link></span>) : 'None right now'}</td></tr>;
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
          <div className="c-4 stack"><h2 className="d2" id="rq-f">Fees you might meet</h2><p className="muted">Standard amounts, before HST. The amounts in your own rental agreement are the ones that apply.</p></div>
          <div className="c-8"><div className="table-scroll" tabIndex={0} role="region" aria-label="Schedule of fees">
            <table className="data"><thead><tr><th scope="col">Fee</th><th scope="col">When</th><th scope="col" className="r">Amount</th></tr></thead>
              <tbody>{fees.map(([a, b, c], i) => <tr key={i}><td>{a}</td><td>{F(b)}</td><td className="r">{F(c)}</td></tr>)}</tbody></table>
          </div></div>
        </div>
      </section>
      <section className="section on-dark" id="rules" aria-labelledby="rq-r">
        <div className="wrap grid">
          <div className="c-4"><h2 className="d2" id="rq-r">Rules of the road</h2></div>
          <div className="c-8"><table className="spec"><tbody>
            {REQ_RULES.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{F(v)}</td></tr>)}
          </tbody></table></div>
        </div>
      </section>
      <CtaBand h="Ready when you are." p="Pick a car and send a request. We take it from there." />
    </div>
  );
}
