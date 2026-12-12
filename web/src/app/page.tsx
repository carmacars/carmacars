import Link from '@/components/Link';
import { cardPhotoCap } from '@/features/phone-gate/rules';
import { Icon } from '@/components/Icon';
import { AnswerBlock } from '@/components/AnswerBlock';
import { CarCard } from '@/components/CarCard';
import { Faq } from '@/components/Faq';
import { Html } from '@/components/Html';
import { JsonLd } from '@/components/JsonLd';
import { SlotCars } from '@/components/SlotCars';
import { Reviews } from '@/components/Reviews';
import { SearchForm } from '@/features/home/SearchForm';
import { Rail } from '@/features/home/Rail';
import { businessLd } from '@/features/seo/business';
import { getSeoPages } from '@/features/seo/data';
import { homeAreaLinks } from '@/features/home/area-links';
import { getBusinessFacts } from '@/features/seo/business-data';
import { getEntityFacts } from '@/features/seo/facts';
import { keyFacts, summary } from '@/features/seo/llms';
import { faqLd, seoMeta } from '@/features/seo/meta';
import { faqItems, fill, getClasses, getCutouts, getFacts, getFleet, getSettings, getTokens, listItems, slotPhoto, siteUrl } from '@/lib/site';
import { HeroExtras } from '@/features/home/HeroExtras';
import { HERO_HEAD, heroExtras } from '@/features/home/hero-extras';
import { rpc } from '@/lib/db/repo';
import { LineDraw } from '@/portable/motion/line-draw';
import { LOGO_PATHS, LOGO_VIEWBOX } from '@/features/home/logo-paths';
import { HOME, HOME_AREAS, HOME_FACTS } from '@/features/site-pages/copy';

export const revalidate = 3600;

export async function generateMetadata() {
  const t = await getTokens();
  // "No deposit surprises": every car's page shows its own deposit before you book, and it is taken about an hour
  // before pickup, never at the request (Program settings take_deposit_lead_minutes)
  return seoMeta({
    title: fill('Car Rental {{city}} | Delivered or Pickup, No Deposit Surprises', t), path: '/',
    description: fill('Car rental in {{city}} from {{minDaily}} a day, delivered to your door or the airport, or picked up. Every car shows its deposit. No payment to request.', t)
  });
}

type Step = { title: string; body: string; who: string };
type Row = { label: string; text: string };
type Opt = { title: string; body: string };

export default async function Home() {
  const [s, f, t, fleet, classes, faq, steps, reqs, cover, hero, deliv, owner, bf, ef] = await Promise.all([
    getSettings(), getFacts(), getTokens(), getFleet(), getClasses(), faqItems('home.faq'), listItems<Step>('home.how_steps'),
    listItems<Row>('home.requirements'), listItems<Opt>('home.coverage_options'), slotPhoto('home.hero'), slotPhoto('home.delivery'), slotPhoto('home.owner'),
    getBusinessFacts(), getEntityFacts()
  ]);
  // 5080: real cars only as cutouts (the side profile keyed out of its studio render) where the sample car stood; the hero in turn
  const cutouts = await getCutouts();
  // REQ-894: the hero's extras are the add-ons the catalogue returns (the first car's list), never a made-up list
  const extras = fleet[0]?.vehicle_id ? heroExtras(await rpc('addons_for_car', { p_vehicle: fleet[0].vehicle_id }).catch(() => null)) : [];
  // 2350: links from home to the indexable landing pages (the GTA areas and the ways to rent)
  const areas = homeAreaLinks(await getSeoPages().catch(() => []));
  const F = (x: string) => fill(x, t);
  const labels = Object.fromEntries(classes.map((c) => [c.code, c.label]));
  const tagline = s.tagline ?? '';
  const [t1, t2] = tagline.includes(', ') ? [tagline.slice(0, tagline.indexOf(', ') + 1), tagline.slice(tagline.indexOf(', ') + 2)] : [tagline, ''];
  const airportsShort = f.airports.map((a) => a.name.replace(/ (International|Toronto City) Airport$/, '')).join(' and ');
  return (
    <div className="p-home">
      <JsonLd graph={[businessLd(s, siteUrl(), { areas: bf.areas, price: bf.price, rating: bf.rating }), faqLd(faq.map((q) => ({ ...q, answer: F(q.answer) })))]} />
      <div className={extras.length > 1 ? 'hero-pin' : undefined} style={extras.length > 1 ? ({ '--hx-n': extras.length } as React.CSSProperties) : undefined}>
      <section className="hero on-dark">
        <div className="hero__media"><SlotCars slot="home.hero" photo={hero} cutouts={cutouts} rotate eager /></div>
        <div className="wrap hero__inner">
          <div className="hero__copy">
            {/* r48 AN: the logo's strokes draw along their lines, then fill (once a session; at once with reduced motion) */}
            <LineDraw className="hero__logo" d={LOGO_PATHS} viewBox={LOGO_VIEWBOX} width={857} height={152} title={s.brand_name} sessionKey="cc-hero-logo" strokeWidth={2.5} ms={1500} />
            <h1 className="eyebrow">Car rental in {s.city}</h1>
            <p className="d-hero">{HERO_HEAD}</p>
            <HeroExtras items={extras} />
            <p className="hero__tag">{t1}{t2 && <> {t2}</>}</p>
            <p className="lead">{F(HOME.lead)}</p>
          </div>
          <SearchForm maxDays={f.max_rental_days} />
        </div>
      </section>
      </div>

      <section className="facts on-dark" aria-label="The short version">
        <div className="wrap"><dl className="facts__list">
          {HOME_FACTS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{F(v)}</dd></div>)}
        </dl></div>
      </section>

      {/* the short answer people skim and AI answer engines quote (2026-10-23-ai-search) */}
      <AnswerBlock lead={summary(ef)} rows={keyFacts(ef)} updated={ef.updated} />

      <section className="section on-dark fleet-rail" aria-labelledby="h-fleet">
        {fleet.length >= 3 ? (
          <Rail
            head={<div><h2 className="d1" id="h-fleet">{HOME.fleetH}</h2><p className="lead muted">{F(HOME.fleetLead)}</p></div>}
            count={7} random={s.featured_mode === 'random'}
            items={fleet.map((c) => ({ key: c.slug, featured: c.is_featured, node: <CarCard c={c} labels={labels} photosMax={cardPhotoCap(f.phone_gate)} /> }))}
            end={<Link href="/cars"><span className="d2">See every car</span><span className="link--go">Open the fleet <Icon name="arrow" /></span></Link>}
          />
        ) : (
          <div className="wrap section-head"><div><h2 className="d1" id="h-fleet">{HOME.fleetH}</h2><p className="lead muted">Our first cars are being photographed. <Link className="link" href="/contact">Ask us</Link> and we will tell you when they are live.</p></div></div>
        )}
      </section>

      <section className="section how" aria-labelledby="h-how">
        <div className="wrap grid">
          <div className="c-5 how__intro"><div className="how__sticky stack">
            <h2 className="d1" id="h-how">{HOME.howH}</h2>
            <p className="lead">{HOME.howLead}</p>
            <p><Link className="link link--go" href="/how-it-works">The full walkthrough <Icon name="arrow" /></Link></p>
          </div></div>
          <div className="c-7 how__steps">
            <span className="how__line fx-grow-y" aria-hidden="true"></span>
            <ol className="seq">{steps.map((st) => <li key={st.title}><div><h3>{st.title}</h3><p>{F(st.body)}</p><span className="seq__who">{st.who}</span></div></li>)}</ol>
          </div>
        </div>
      </section>

      <section className="band on-dark" aria-labelledby="h-deliv">
        <div className="band__media photo fx-drift"><SlotCars slot="home.delivery" photo={deliv} cutouts={cutouts} rotate offset={9} /></div>
        <div className="wrap band__inner"><div className="band__copy stack">
          <h2 className="d1" id="h-deliv">{HOME.deliveryH}</h2>
          <p className="lead">{HOME.deliveryLead}</p>
          <dl className="band__facts"><div><dt>Each way</dt><dd className="num" data-count>{F('From {{delMin}}')}</dd></div><div><dt>Airports</dt><dd>{airportsShort}</dd></div></dl>
          <p className="small muted">{HOME.deliveryNote}</p>
          <p><Link className="btn btn--light" href="/delivery">How delivery works</Link></p>
        </div></div>
      </section>

      <section className="section" aria-labelledby="h-req">
        <div className="wrap grid">
          <div className="c-6 stack-lg">
            <h2 className="d2" id="h-req">{HOME.reqH}</h2>
            <table className="spec"><tbody>{reqs.map((r) => <tr key={r.label}><th scope="row">{r.label}</th><td>{F(r.text)}</td></tr>)}</tbody></table>
            <p><Link className="link link--go" href="/requirements">Requirements in full <Icon name="arrow" /></Link></p>
          </div>
          <div className="c-5 s-8 stack-lg cover">
            <h2 className="d2" id="h-cov">{HOME.coverH}</h2>
            <p>{HOME.coverLead}</p>
            <ol className="cover__opts">{cover.map((o, i) => <li key={o.title}><span className="cover__n">Option {i + 1}</span><h3>{o.title}</h3><p className="muted small">{F(o.body)}</p></li>)}</ol>
            <p className="small">{F(HOME.coverNote)}</p>
          </div>
        </div>
      </section>

      <section className="owner-band on-red" aria-labelledby="h-own">
        <div className="wrap owner-band__grid">
          <div className="stack">
            <h2 className="d1" id="h-own">{HOME.ownerH}</h2>
            <p className="lead">{F(HOME.ownerLead)}</p>
            <p><Link className="btn btn--light btn--lg" href="/list-your-car">List your car</Link></p>
          </div>
          <div className="owner-band__media photo fx-wipe"><SlotCars slot="home.owner" photo={owner} cutouts={cutouts} parade sizes="(min-width: 48rem) 50vw, 100vw" /></div>
        </div>
      </section>

      <section className="section" aria-labelledby="h-rev">
        <div className="wrap grid">
          <div className="c-4"><h2 className="d2" id="h-rev">{HOME.reviewsH}</h2></div>
          <div className="c-8"><Reviews /></div>
        </div>
      </section>

      {(areas.places.length > 0 || areas.uses.length > 0) && (
        <section className="section" aria-labelledby="h-areas" data-testid="home-areas">
          <div className="wrap grid">
            <div className="c-4"><h2 className="d2" id="h-areas">{HOME_AREAS.h}</h2><p><Link className="link link--go" href="/car-rental">{HOME_AREAS.all} <Icon name="arrow" /></Link></p></div>
            <div className="c-8 stack">
              {areas.places.length > 0 && <nav aria-label="Areas we deliver to"><ul className="chips">{areas.places.map((p) => <li key={p.slug}><Link prefetch={false} className="chip" href={p.path}>Car rental in {p.name.replace(/ \(.*\)$/, '')}</Link></li>)}</ul></nav>}
              {areas.uses.length > 0 && <nav aria-label="Ways to rent"><ul className="chips">{areas.uses.map((p) => <li key={p.slug}><Link prefetch={false} className="chip" href={p.path}>{p.name}</Link></li>)}</ul></nav>}
            </div>
          </div>
        </section>
      )}

      <section className="section on-grey" aria-labelledby="h-faq">
        <div className="wrap grid">
          <div className="c-4 stack"><h2 className="d2" id="h-faq">{HOME.faqH}</h2><p><Link className="link link--go" href="/faq">All questions <Icon name="arrow" /></Link></p></div>
          <div className="c-8"><Faq items={faq.map((q) => ({ question: F(q.question), answer: F(q.answer) }))} /></div>
        </div>
      </section>

      <section className="section--tight on-red cta-band" aria-labelledby="h-carma">
        <div className="wrap cta-band__in">
          <div><h2 className="d1" id="h-carma">{t.carma}</h2><Html as="p" className="lead" html={HOME.cta} /></div>
          <Link className="btn btn--light btn--lg" href="/cars">Find a car</Link>
        </div>
      </section>
    </div>
  );
}
