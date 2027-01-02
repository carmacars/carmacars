import Link from '@/components/Link';
import { AnswerBlock } from '@/components/AnswerBlock';
import { SitePageHead } from '@/components/Blocks';
import { Faq } from '@/components/Faq';
import { JsonLd } from '@/components/JsonLd';
import type { ChauffeurServices } from '@/features/chauffeur/schema';
import { breadcrumbLd, faqLd, type Trail } from '@/features/seo/meta';
import { rpc } from '@/lib/db/repo';
import { money } from '@/lib/format';
import { fill, getSettings, getTokens, siteUrl, type Tokens } from '@/lib/site';
import { CHAUFFEUR_HUB, CHAUFFEUR_INTENTS, FAMILY_CITIES, OWNER_HUB, OWNER_INTENTS, chauffeurCityPath, chauffeurPath, ownerCityPath, ownerPath, type Faq as FaqItem } from './content';
import '@/styles/seo.css';

export interface PageSpec { kind: 'chauffeur' | 'owner'; path: string; h1: string; kicker: string; lead: string; sections: Array<{ h: string; p: string }>; faq: FaqItem[]; trail: Trail; crumbName: string }

const load = async () => (await rpc('chauffeur_services', {})) as unknown as ChauffeurServices;

/** The tokens of the copy: the live settings, and for the chauffeur the live minimum hours (chMin). */
export async function familyTokens(kind: 'chauffeur' | 'owner'): Promise<{ t: Tokens; c: ChauffeurServices | null }> {
  const [t0, c] = await Promise.all([getTokens(), kind === 'chauffeur' ? load() : Promise.resolve(null)]);
  return { t: { ...t0, chMin: String(c?.min_hours ?? 2) }, c };
}

export const CHAUFFEUR_STEPS: Array<[string, string]> = [
  ['Send a request', 'The vehicle, the date and start time, the hours, where we pick you up and drop you off. No payment to ask.'],
  ['We confirm and quote', 'We check the vehicle and the driver for your time and send the quote by email.'],
  ['Your chauffeur arrives', 'On time, at the pickup address, for the hours you booked. Extra time is added by the hour.']];
export const OWNER_STEPS: Array<[string, string]> = [
  ['Tell us about the car', 'Year, make, model, kilometres, and whether it is owned outright, financed or leased.'],
  ['Sign the agreements', 'An enrolment agreement and a title agreement, signed online.'],
  ['One registry visit', 'We fill in the forms, book the visit and attend with you. You pay ServiceOntario directly.'],
  ['Tracker and insurance', 'We install a GPS tracker and add the car to our fleet policy.'],
  ['Photos, listing, first booking', 'We detail the car, photograph it and list it. Then it is open for requests.']];

// The pages of the chauffeur and owner families (REQ-701): an intent page or a city page. Every price and term is read
// live (the same sources as /chauffeur and /list-your-car); the copy only holds {{tokens}} (content.ts).
export async function ChauffeurOwnerPage({ spec }: { spec: PageSpec }) {
  const [s, { t, c }] = await Promise.all([getSettings(), familyTokens(spec.kind)]);
  const F = (x: string) => fill(x, t);
  const url = siteUrl() + spec.path, hub = spec.kind === 'chauffeur' ? CHAUFFEUR_HUB : OWNER_HUB;
  const steps = spec.kind === 'chauffeur' ? CHAUFFEUR_STEPS : OWNER_STEPS;
  const faq = spec.faq.map((q) => ({ question: F(q.question), answer: F(q.answer) }));
  const lead = F(spec.lead);
  const low = c && c.vehicles.length ? Math.min(...c.vehicles.map((v) => v.rate_3plus_cents)) : null;
  const rows: Array<[string, string]> = spec.kind === 'chauffeur'
    ? [...(c && c.vehicles.length ? [['Vehicles', c.vehicles.map((v) => `${v.name} (up to ${v.passengers})`).join(', ')] as [string, string]] : []),
      ...(low !== null && Number.isFinite(low) ? [['Price from', `${money(low)} an hour for 3 hours or more, before HST`] as [string, string]] : []),
      ['Minimum', `${t.chMin} hours`], ['How to book', 'Send a request with the date, time and route. We confirm the vehicle and the price before you pay.']]
    : [['Payout', F('{{payoutDay}} of each month')], ['Minimum term', 'None'], ['Notice to leave', F('{{exitNotice}}')], ['Security deposit', 'None'], ['Your own use', 'Free when not booked']];
  const cta = spec.kind === 'chauffeur' ? { href: '/chauffeur/request', label: 'Request a chauffeur' } : { href: '/list-your-car/apply', label: 'Apply to list your car' };
  const ld = spec.kind === 'chauffeur'
    ? { '@type': 'Service', '@id': `${url}#service`, name: spec.crumbName, serviceType: 'Chauffeur service', url, description: lead, provider: { '@id': `${siteUrl()}/#business` }, areaServed: { '@type': 'City', name: s.city } }
    : { '@type': 'Service', '@id': `${url}#service`, name: spec.crumbName, serviceType: 'Car owner program', url, description: lead, provider: { '@id': `${siteUrl()}/#business` }, areaServed: { '@type': 'City', name: s.city } };
  const howTo = { '@type': 'HowTo', name: spec.kind === 'chauffeur' ? 'How to book a chauffeur' : 'How to list your car', inLanguage: 'en-CA',
    step: steps.map(([name, text], i) => ({ '@type': 'HowToStep', position: i + 1, name, text })) };
  const intents = spec.kind === 'chauffeur' ? CHAUFFEUR_INTENTS : OWNER_INTENTS;
  const ip = spec.kind === 'chauffeur' ? chauffeurPath : ownerPath, cp = spec.kind === 'chauffeur' ? chauffeurCityPath : ownerCityPath;
  return (
    <div className={`p-landing ${spec.kind === 'chauffeur' ? 'p-chauffeur' : 'p-owners'}`} data-page={`${spec.kind}-family`}>
      <JsonLd graph={[breadcrumbLd(spec.trail, spec.path), ld, howTo, faqLd(faq), { '@type': 'WebPage', '@id': `${url}#page`, url, name: F(spec.h1), about: { '@id': `${siteUrl()}/#business` } }]} />
      <SitePageHead trail={spec.trail} h1={F(spec.h1)} lead={lead} />
      <AnswerBlock lead={lead} rows={rows} />
      <section className="section--tight" aria-labelledby="h-more"><div className="wrap stack-lg">
        {spec.sections.map((x, i) => <div key={x.h} className="stack"><h2 className="d2" id={i === 0 ? 'h-more' : undefined}>{F(x.h)}</h2><p className="measure">{F(x.p)}</p></div>)}
        <p><Link className="btn btn--primary btn--lg" href={cta.href}>{cta.label}</Link></p>
      </div></section>
      <section className="section--tight" aria-labelledby="h-steps"><div className="wrap stack">
        <h2 className="d2" id="h-steps">{spec.kind === 'chauffeur' ? 'How booking works' : 'How listing works'}</h2>
        <ol className="seq">{steps.map(([h, p]) => <li key={h}><div><h3>{h}</h3><p>{p}</p></div></li>)}</ol>
      </div></section>
      <section className="section--tight" aria-labelledby="h-faq"><div className="wrap stack"><h2 className="d2" id="h-faq">Questions people ask</h2><Faq items={faq} /></div></section>
      <section className="section--tight" aria-labelledby="h-where"><div className="wrap landing__body stack">
        <h2 className="d2" id="h-where">{spec.kind === 'chauffeur' ? 'More about our chauffeur service' : 'More about listing your car'}</h2>
        <div className="landing__cols">
          <nav aria-label="By need"><ul className="linklist">{intents.map((i) => <li key={i.slug}><Link prefetch={false} className="link" href={ip(i.slug)}>{F(i.kicker)}</Link></li>)}</ul></nav>
          <nav aria-label="By city"><ul className="linklist">{FAMILY_CITIES.map((x) => <li key={x.slug}><Link prefetch={false} className="link" href={cp(x.slug)}>{spec.kind === 'chauffeur' ? `Chauffeur in ${x.name}` : `List your car in ${x.name}`}</Link></li>)}</ul></nav>
        </div>
        <p className="small muted">Back to <Link prefetch={false} className="link" href={hub}>{spec.kind === 'chauffeur' ? 'the chauffeur service' : 'the owner program'}</Link>.</p>
      </div></section>
    </div>
  );
}
