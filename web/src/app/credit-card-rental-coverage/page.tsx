import Link from '@/components/Link';
import { CARD_COVERAGE as W } from '@/features/site-pages/pages-b';
import { ServicePromo } from '@/features/services/ServicePromo';
import { CtaBand, SitePageHead } from '@/components/Blocks';
import { Faq } from '@/components/Faq';
import { JsonLd } from '@/components/JsonLd';
import { Affiliate } from '@/features/coverage/Affiliate';
import { CardTable } from '@/features/coverage/CardTable';
import { cardFaq, checkedOn, reaching, type CardList } from '@/features/coverage/cards';
import { breadcrumbLd, faqLd, type Trail, seoMeta } from '@/features/seo/meta';
import { rpc } from '@/lib/db/repo';

// Which credit cards include rental car damage coverage (0131, docs/changes/2026-10-24-credit-card-coverage.md): the list
// of Admin > Settings > Card coverage, with the value limits first (many of the cars are priced above them), what to do
// at the counter, and the plain rule that the card's issuer decides every claim.
export const revalidate = 3600;
const PATH = '/credit-card-rental-coverage';
const trail: Trail = [['Home', '/'], ['Requirements and coverage', '/requirements'], ['Credit card rental coverage']];
const load = async () => ((await rpc('card_coverage_public', {})) as unknown as CardList | null) ?? { cards: [], checked: null, oldest: null };

export async function generateMetadata() {
  return seoMeta({ title: 'Credit cards with rental car coverage in Canada | CarmaCars', path: PATH,
    description: 'Which Canadian and US credit cards include rental car damage coverage: car value limits (MSRP), longest rental, exclusions and each issuer’s guide.' });
}

export default async function CardCoverage() {
  const list = await load();
  const ca = list.cards.filter((c) => c.country === 'CA' && c.coverage !== 'none');
  const at = (n: number) => ca.filter((c) => c.max_msrp_cents === n * 100).length;
  const high = reaching(ca, 100000);
  const faq = cardFaq(list.cards);
  return (
    <div className="p-req p-cards">
      <JsonLd graph={[breadcrumbLd(trail, PATH), faqLd(faq)]} />
      <SitePageHead trail={trail} h1={W.h1} lead={W.lead} />
      <section className="section" aria-labelledby="cc-first">
        <div className="wrap grid">
          <div className="c-4 stack"><h2 className="d2" id="cc-first">{W.firstH}</h2></div>
          <div className="c-8 stack-lg">
            <div className="alert alert--error" data-testid="card-coverage-limits">
              <span className="alert__title">{W.limitsTitle}</span>
              <span>{W.limitsBody}<Link className="link" href="/car-rental/opcf-27">{W.limitsLink}</Link>{W.limitsTail}</span>
            </div>
            <div className="cc-limits">
              <div><p className="cc-limits__n">{at(65000)}</p><p className="small">{W.at65}</p></div>
              <div><p className="cc-limits__n">{at(85000)}</p><p className="small">{W.at85}</p></div>
              <div><p className="cc-limits__n">{high.length}</p><p className="small">{W.reach(high.map((c) => `${c.issuer} ${c.card}`).join(', '))}</p></div>
            </div>
            <p className="small muted measure">{W.askValue}</p>
          </div>
        </div>
      </section>
      <section className="section on-grey" aria-labelledby="cc-list">
        <div className="wrap stack-lg">
          <div className="stack">
            <h2 className="d2" id="cc-list">{W.listH}</h2>
            <div className="alert" data-testid="card-coverage-confirm">
              <span className="alert__title">{W.confirmTitle}</span>
              <span>{W.confirmBody}</span>
            </div>
            <p className="small muted">{W.checked(list.checked ? checkedOn(list.checked) : null)}</p>
          </div>
          <CardTable rows={list.cards} />
        </div>
      </section>
      <section className="section" aria-labelledby="cc-check">
        <div className="wrap grid">
          <div className="c-4 stack"><h2 className="d2" id="cc-check">{W.checkH}</h2><p className="muted">{W.checkLead}</p></div>
          <div className="c-8 stack-lg">
            <ol className="ticks ticks--n" data-testid="card-coverage-checklist">
              {W.checklist.map(([h, p]) => <li key={h}><b>{h}</b> {p}</li>)}
            </ol>
            <Affiliate placement="card_guide" />
            <p className="small muted measure">{W.p2p}<Link className="link" href="/requirements#coverage">{W.p2pLink}</Link>.</p>
          </div>
        </div>
      </section>
      <section className="section on-grey" aria-labelledby="cc-faq">
        <div className="wrap grid">
          <div className="c-4"><h2 className="d2" id="cc-faq">{W.faqH}</h2></div>
          <div className="c-8"><Faq items={faq} compact /></div>
        </div>
      </section>
      <CtaBand h={W.ctaH} p={W.ctaP} />
      {/* r48: the other services */}
      <ServicePromo exclude="coverage" pageKey="/credit-card-rental-coverage" />
    </div>
  );
}
