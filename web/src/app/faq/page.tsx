import Link from '@/components/Link';
import { FAQ_SEARCH, HEADS, CRUMB } from '@/features/site-pages/copy';
import { CtaBand, SitePageHead } from '@/components/Blocks';
import { Faq } from '@/components/Faq';
import { FaqFilter } from '@/components/FaqFilter';
import { JsonLd } from '@/components/JsonLd';
import { breadcrumbLd, faqLd, type Trail, seoMeta } from '@/features/seo/meta';
import { faqItems, fill, getBlocks, getTokens } from '@/lib/site';
import type { FaqItem } from '@/lib/types';

export const revalidate = 3600;
const trail: Trail = [[CRUMB.home, '/'], [CRUMB['faq']]];

export async function generateMetadata() {
  const t = await getTokens();
  return seoMeta({ title: fill('FAQ: renting a car from {{brand}} in {{city}}', t), path: '/faq',
    description: fill('Answers about booking, age and licence rules, coverage, deposits, delivery, kilometres, tolls, cancelling and listing your car with {{brand}}.', t) });
}

export default async function FaqPage() {
  const [t, blocks, owner] = await Promise.all([getTokens(), getBlocks(), faqItems('owners.faq')]);
  const F = (x: string) => fill(x, t);
  const groups = blocks.filter((b) => b.page === 'faq' && b.kind === 'faq')
    .map((b) => ({ title: b.body ?? '', id: String(b.data.id), items: (b.data.items as FaqItem[]).map((q) => ({ question: F(q.question), answer: F(q.answer) })) }));
  const ownerGroup = groups.find((g) => g.id === 'owners');
  if (ownerGroup && !ownerGroup.items.length) ownerGroup.items = owner.slice(0, 5).map((q) => ({ question: F(q.question), answer: F(q.answer) }));
  return (
    <div className="p-faq">
      <JsonLd graph={[breadcrumbLd(trail, '/faq'), faqLd(groups.flatMap((g) => g.items))]} />
      <SitePageHead trail={trail} h1={HEADS.faq.h1} lead={HEADS.faq.lead} />
      <section className="section">
        <div className="wrap grid">
          <aside className="c-4"><div className="how__sticky stack-lg">
            <FaqFilter />
            <nav aria-label="Topics"><ul className="toc">{groups.map((g) => <li key={g.id}><a href={`#${g.id}`}>{g.title}</a></li>)}</ul></nav>
          </div></aside>
          <div className="c-8 stack-lg">
            {groups.map((g) => (
              <section key={g.id} id={g.id} data-faq-group aria-labelledby={`fq-${g.id}`} className="stack">
                <h2 className="d3" id={`fq-${g.id}`}>{g.title}</h2>
                <Faq items={g.items} />
              </section>
            ))}
            <div className="empty" data-faq-none hidden><p className="d3">{FAQ_SEARCH.none}</p><p className="muted">{FAQ_SEARCH.noneP[0]}<Link className="link" href="/contact">{FAQ_SEARCH.noneP[1]}</Link>{FAQ_SEARCH.noneP[2]}</p></div>
          </div>
        </div>
      </section>
      <CtaBand h={HEADS.faq.ctaH} p={HEADS.faq.ctaP} btn={['Contact us', '/contact']} />
    </div>
  );
}
