import Link from '@/components/Link';
import { SitePageHead, CtaBand } from '@/components/Blocks';
import { JsonLd } from '@/components/JsonLd';
import { DepthSections } from '@/features/seo/Depth';
import type { DepthText } from '@/features/seo/depth';
import { breadcrumbLd, faqLd, seoMeta, type Trail } from '@/features/seo/meta';
import { inSearch } from '@/features/seo/scope';
import { fill, getTokens, siteUrl, type Tokens } from '@/lib/site';
import { GET_STARTED, PARTNER_APPLY, PARTNER_HUB, PARTNER_INTENTS, pageFaq, pageSections, partnerPath, placeLabel, type Intent, type PartnerPlace } from './content';
import '@/styles/seo.css';

// REQ-825: one page per partner intent, and per intent and place. Server-rendered, the board of the REQ-815 layout.
const words = (d: DepthText) => d.sections.reduce((n, s) => n + s.paras.join(' ').split(/\s+/).length, 0);

export async function partnerMeta(intent: Intent, place: PartnerPlace | null) {
  const t = (await getTokens()) as Tokens;
  const label = place ? placeLabel(place) : 'the US and Canada';
  const f = (x: string) => fill(x, { ...t, place: label });
  // each place has its own description, and a long place name drops the brand rather than run over 70 characters
  const title = f(intent.title);
  return seoMeta({ title: title.length > 70 ? title.replace(/ \| [^|]*$/, '') : title, path: partnerPath(intent.slug, place?.slug), noindex: !!place && !(await inSearch(partnerPath(intent.slug, place.slug), (strong) => !strong)), description: f(`${intent.kicker} in {{place}}. ${intent.lead}`).slice(0, 158).replace(/\s+\S*$/, '') });
}

export async function PartnerPage({ intent, place }: { intent: Intent; place: PartnerPlace | null }) {
  const t0 = await getTokens();
  const label = place ? placeLabel(place) : 'the US and Canada';
  const t: Tokens = { ...(t0 as Tokens), place: label };
  const F = (x: string) => fill(x, t);
  const path = partnerPath(intent.slug, place?.slug);
  const url = siteUrl() + path;
  const base = t.brand ?? 'CarmaCars';
  const data = { intent, place, base, served: `${t.city ?? 'Toronto'} and the area` };
  const sections = pageSections(data).map((s) => ({ ...s, heading: F(s.heading), paras: s.paras.map(F) }));
  const faq = pageFaq(data).map((q) => ({ question: F(q.question), answer: F(q.answer) }));
  const d: DepthText = { sections, faq, attributions: place ? ['Place data: GeoNames (CC BY 4.0), OpenStreetMap contributors (ODbL) and the US Census Gazetteer'] : [], words: 0 };
  d.words = words(d);
  const trail: Trail = [['Home', '/'], ['Partner program', PARTNER_HUB], [F(intent.kicker), partnerPath(intent.slug)], ...(place ? [[label] as [string]] : [])];
  if (!place) trail.pop();
  else trail[2] = [F(intent.kicker), partnerPath(intent.slug)];
  const lead = F(intent.lead);
  const apply = `${PARTNER_APPLY}?from=${encodeURIComponent(path)}`;
  const ld = [breadcrumbLd(trail, path), { '@type': 'Service', '@id': `${url}#service`, name: F(intent.h1), serviceType: 'Rental fleet partner program', url, description: lead, provider: { '@id': `${siteUrl()}/#business` },
    areaServed: place ? { '@type': place.kind === 'city' ? 'City' : place.kind === 'province' ? 'AdministrativeArea' : 'Country', name: place.name } : [{ '@type': 'Country', name: 'United States' }, { '@type': 'Country', name: 'Canada' }] },
    { '@type': 'HowTo', name: 'How to become a rental partner', inLanguage: 'en', step: GET_STARTED.map((s, i) => ({ '@type': 'HowToStep', position: i + 1, name: s.title, text: s.sub })) },
    faqLd(faq), { '@type': 'WebPage', '@id': `${url}#page`, url, name: F(intent.h1), about: { '@id': `${siteUrl()}/#business` } }];
  return (
    <div className="p-landing p-partner-rental" data-page="partner-rental-family">
      <JsonLd graph={ld} />
      <SitePageHead trail={trail} h1={F(intent.h1)} lead={lead} />
      <section className="section--tight"><div className="wrap stack">
        <p><Link className="btn btn--primary btn--lg" href={apply} data-testid="partner-apply">Apply to be a partner</Link></p>
        <DepthSections d={d} faq />
      </div></section>
      <CtaBand h="Put your cars in front of renters" p="Apply in a few minutes. No listing fee, and no promise of volume: earnings depend on the bookings your cars get." btn={['Apply to be a partner', apply]} />
      <section className="section--tight" aria-labelledby="h-more-partner"><div className="wrap landing__body stack">
        <h2 className="d2" id="h-more-partner">More for rental companies{place ? ` in ${label}` : ''}</h2>
        <nav aria-label="By need"><ul className="linklist">{PARTNER_INTENTS.filter((i) => i.slug !== intent.slug).map((i) => <li key={i.slug}><Link prefetch={false} className="link" href={partnerPath(i.slug, place?.slug)}>{F(i.kicker)}</Link></li>)}</ul></nav>
        <p className="small muted">Back to <Link prefetch={false} className="link" href={PARTNER_HUB}>the partner program</Link>.</p>
      </div></section>
    </div>
  );
}
