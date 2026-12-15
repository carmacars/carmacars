import Link from '@/components/Link';
import { AnswerBlock } from '@/components/AnswerBlock';
import { Crumbs } from '@/components/Crumbs';
import { Faq } from '@/components/Faq';
import { JsonLd } from '@/components/JsonLd';
import { BusinessInfo } from '@/features/seo/BusinessInfo';
import { ServicePromo } from '@/features/services/ServicePromo';
import { breadcrumbLd, faqLd, type Trail } from '@/features/seo/meta';
import { fill, getSettings, getTokensLite, siteUrl } from '@/lib/site';
import { GUIDES_HUB, HUB_FAQ, HUB_LEAD, HUB_ROWS, TURO_HUB, TURO_HUB_TITLE, TURO_PAGES, turoPath, type TuroPage as Page } from './content';
import '@/styles/seo.css';

// REQ-211: the Turo problems pages (static copy; amounts and hours are tokens filled from the site's own facts).
// Every claim about Turo cites its public page in the Sources list (content.ts says what each page was read for).
export async function TuroPageView({ page, path, trail }: { page: Page | null; path: string; trail: Trail }) {
  const [t, s] = await Promise.all([getTokensLite(), getSettings()]);
  const F = (x: string) => fill(x, t);
  const h1 = page ? page.h1 : TURO_HUB_TITLE;
  const lead = F(page ? page.lead : HUB_LEAD);
  const rows = (page ? page.rows : HUB_ROWS).map(([k, v]) => [F(k), F(v)] as [string, string]);
  const faq = (page ? page.faq : HUB_FAQ).map((f) => ({ question: F(f.question), answer: F(f.answer) }));
  const url = siteUrl() + path;
  return (
    <div className="p-landing" data-page="turo-problems">
      <JsonLd graph={[breadcrumbLd(trail, path), faqLd(faq), { '@type': 'WebPage', '@id': `${url}#page`, url, name: h1, description: lead, inLanguage: 'en-CA', about: { '@id': `${siteUrl()}/#business` } }]} />
      <section className="page-head on-dark"><div className="wrap">
        <Crumbs trail={trail} />
        <h1 className="d1 landing__h1">{h1}</h1>
        <p className="lead muted">{lead}</p>
      </div></section>
      <AnswerBlock lead={lead} rows={rows} title="The short answer" />
      {page && page.sections.map((x) => (
        <section key={x.heading} className="section--tight"><div className="wrap landing__body stack">
          <h2 className="d2">{F(x.heading)}</h2>
          {x.paras.map((p) => <p key={p}>{F(p)}</p>)}
        </div></section>
      ))}
      <section className="section--tight" aria-labelledby="h-faq"><div className="wrap stack"><h2 className="d2" id="h-faq">Questions people ask</h2><Faq items={faq} /></div></section>
      <section className="section--tight" aria-labelledby="h-more"><div className="wrap landing__body stack">
        {page && page.sources.length > 0 && <><h2 className="d3" id="h-src">Sources</h2>
          <p className="small muted">Pages we read on December 4, 2026. Policies change, so check the page itself.</p>
          <ul className="linklist">{page.sources.map((x) => <li key={x.url}><a className="link" href={x.url} rel="noopener noreferrer" target="_blank">{x.label}</a></li>)}</ul></>}
        <h2 className="d3" id="h-more">More on this</h2>
        <ul className="linklist">
          {!page ? null : <li><Link prefetch={false} className="link" href={TURO_HUB}>{TURO_HUB_TITLE}</Link></li>}
          {TURO_PAGES.filter((x) => x.slug !== page?.slug).map((x) => <li key={x.slug}><Link prefetch={false} className="link" href={turoPath(x.slug)}>{x.title}</Link></li>)}
          <li><Link prefetch={false} className="link" href={GUIDES_HUB}>Rental guides</Link></li>
          <li><Link prefetch={false} className="link" href="/requirements">Requirements to rent from {s.brand_name}</Link></li>
          <li><Link prefetch={false} className="link" href="/how-it-works">How it works</Link></li>
          <li><Link prefetch={false} className="link" href="/cancellation-policy">Cancellation policy</Link></li>
        </ul>
        <p className="small muted">{s.brand_name} is not part of Turo. Turo is a trademark of its owner. This page is general information, not legal or insurance advice.</p>
      </div></section>
      {/* REQ-170, REQ-076: the business block and every offer */}
      <div className="wrap landing__body"><BusinessInfo /></div>
      <ServicePromo pageKey={path} />
    </div>
  );
}
