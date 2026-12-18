import Link from '@/components/Link';
import { AnswerBlock } from '@/components/AnswerBlock';
import { Crumbs } from '@/components/Crumbs';
import { Faq } from '@/components/Faq';
import { JsonLd } from '@/components/JsonLd';
import { breadcrumbLd, faqLd, type Trail } from '@/features/seo/meta';
import { getSettings, siteUrl } from '@/lib/site';
import { ACCIDENT_BAND, ACCIDENT_CITIES, ACCIDENT_HUB, ACCIDENT_INSURERS, ACCIDENT_SCENARIOS, ACCIDENT_WORDS as W, CALL_SUB, FAQ, HUB_TITLE, STEPS, answerRows, cityPath, cityScenarioPath, insurerPath, scenarioPath, type Step } from './content';
import '@/styles/seo.css';

// The accident help pages (REQ-703): the hub, a page per city and a page per insurer share this body. The steps are
// numbered so an answer engine can quote them, and marked up as a HowTo with the FAQ (content.ts says where each rule is from).
export async function AccidentHelpPage({ h1, lead, path, trail, crumbName, extra = [], areaName = 'Ontario', citySlug }: { h1: string; lead: string; path: string; trail: Trail; crumbName?: string; extra?: Step[]; areaName?: string; citySlug?: string }) {
  const s = await getSettings();
  const url = siteUrl() + path;
  const howTo = { '@type': 'HowTo', name: crumbName ?? HUB_TITLE, description: lead, inLanguage: 'en-CA',
    step: [...extra, ...STEPS].map((x, i) => ({ '@type': 'HowToStep', position: i + 1, name: x.title, text: x.text })) };
  return (
    <div className="p-landing p-accident" data-page="accident-help">
      <JsonLd graph={[breadcrumbLd(trail, path), howTo, faqLd([...FAQ]), { '@type': 'Service', '@id': `${url}#service`, serviceType: 'Accident help: claim help, towing, body shop repairs and replacement rental car delivery', provider: { '@id': `${siteUrl()}/#business` },
        areaServed: { '@type': 'AdministrativeArea', name: areaName }, ...(s.phone ? { availableChannel: { '@type': 'ServiceChannel', servicePhone: { '@type': 'ContactPoint', telephone: s.phone, contactType: 'customer service' } } } : {}) },
        { '@type': 'WebPage', '@id': `${url}#page`, url, name: h1, about: { '@id': `${siteUrl()}/#business` } }]} />
      <section className="page-head on-dark"><div className="wrap">
        <Crumbs trail={trail} />
        <h1 className="d1 landing__h1">{h1}</h1>
        <p className="lead muted">{CALL_SUB}</p>
        {s.phone && <p className="row landing__cta"><a className="btn btn--primary btn--lg" href={`tel:${s.phone}`}>{W.call(s.phone_display)}</a></p>}
      </div></section>
      <AnswerBlock lead={lead} rows={answerRows(s.brand_name)} title={W.short} />
      <section className="section--tight" aria-labelledby="h-steps"><div className="wrap stack">
        <h2 className="d2" id="h-steps">{W.steps}</h2>
        <ol className="seq">{[...extra, ...STEPS].map((x) => <li key={x.title}><div><h3>{x.title}</h3><p>{x.text}</p></div></li>)}</ol>
      </div></section>
      <section className="section--tight" aria-labelledby="h-faq"><div className="wrap stack"><h2 className="d2" id="h-faq">{W.faq}</h2><Faq items={[...FAQ]} /></div></section>
      <section className="section--tight" aria-labelledby="h-where"><div className="wrap landing__body stack">
        <h2 className="d2" id="h-where">{W.where}</h2>
        <div className="landing__cols">
          <nav aria-label="Accident help by city"><ul className="linklist">{ACCIDENT_CITIES.map((c) => <li key={c.slug}><Link prefetch={false} className="link" href={cityPath(c.slug)}>{W.city(c.name)}</Link></li>)}</ul></nav>
          <nav aria-label="Accident help by situation"><ul className="linklist">{ACCIDENT_SCENARIOS.map((x) => <li key={x.slug}><Link prefetch={false} className="link" href={citySlug ? cityScenarioPath(citySlug, x.slug) : scenarioPath(x.slug)}>{`Car accident: ${x.name}${citySlug ? ` in ${areaName}` : ''}`}</Link></li>)}</ul></nav>
          <nav aria-label="Accident help by insurer"><ul className="linklist">{ACCIDENT_INSURERS.map((i) => <li key={i.slug}><Link prefetch={false} className="link" href={insurerPath(i.slug)}>{W.insurer(i.name)}</Link></li>)}</ul></nav>
        </div>
        <p className="small muted">Back to <Link prefetch={false} className="link" href={ACCIDENT_HUB}>{HUB_TITLE}</Link>, or see <Link prefetch={false} className="link" href="/car-rental/insurance-replacement">insurance replacement rentals</Link> and <Link prefetch={false} className="link" href="/body-shop">our body shop</Link>.</p>
      </div></section>
    </div>
  );
}

/** The band above the footer on every public page (components/Footer.tsx): the accident line with a call button and the hub. */
export function AccidentBand({ phone, phoneDisplay }: { phone: string | null; phoneDisplay: string | null }) {
  return (
    <section className="accident-band" aria-label="Accident help" data-testid="accident-band">
      <p className="accident-band__t"><strong>{ACCIDENT_BAND.title}</strong> <span>{CALL_SUB}</span></p>
      <p className="accident-band__a">
        {phone && <a className="btn btn--primary" href={`tel:${phone}`}>Call {phoneDisplay || 'us'}</a>}
        <Link prefetch={false} className="btn btn--ghost" href={ACCIDENT_HUB}>{ACCIDENT_BAND.link}</Link>
      </p>
    </section>
  );
}
