import Link from '@/components/Link';
import { PageHead } from '@/components/Blocks';
import { JsonLd } from '@/components/JsonLd';
import { PARTNER_APPLY, PARTNER_HUB, PARTNER_INTENTS, partnerPath } from '@/features/partner-pages/content';
import { partnerRoots } from '@/features/partner-pages/data';
import { breadcrumbLd, seoMeta, type Trail } from '@/features/seo/meta';
import { fill, getTokens, type Tokens } from '@/lib/site';
import '@/styles/seo.css';

// REQ-824: the partner program hub: every intent, and every country, province and state.
export const revalidate = 86400;
const trail: Trail = [['Home', '/'], ['Partner program']];
export async function generateMetadata() {
  return seoMeta({ title: 'Partner program for car rental companies in the US and Canada | CarmaCars', path: PARTNER_HUB,
    description: 'Car rental companies: list your cars on CarmaCars and receive rental requests. No listing fee, commission only on a booked rental.' });
}
export default async function Page() {
  const [t0, roots] = await Promise.all([getTokens(), partnerRoots()]);
  const t: Tokens = { ...(t0 as Tokens), place: 'the US and Canada' };
  const main = PARTNER_INTENTS[0]!.slug;
  return (
    <div className="p-landing p-partner-rental" data-page="partner-rental-hub">
      <JsonLd graph={[breadcrumbLd(trail, PARTNER_HUB)]} />
      <PageHead trail={trail} h1="The partner program for car rental companies" lead={`${t.brand ?? 'CarmaCars'} lists partner rental cars and takes the bookings. There is no listing fee: ${t.brand ?? 'CarmaCars'} keeps a commission of each rental it books. Rental companies in any US state or Canadian province can apply.`} />
      <section className="section--tight"><div className="wrap landing__body stack">
        <p><Link className="btn btn--primary btn--lg" href={PARTNER_APPLY}>Apply to be a partner</Link></p>
        <h2 className="d2">What rental companies look for</h2>
        <ul className="linklist">{PARTNER_INTENTS.map((i) => <li key={i.slug}><Link prefetch={false} className="link" href={partnerPath(i.slug)}>{fill(i.kicker, t)}</Link></li>)}</ul>
        {(['CA', 'US'] as const).map((c) => {
          const list = roots.filter((r) => r.country === c);
          const head = list.find((r) => r.kind === 'country');
          return list.length ? (
            <div key={c} className="stack"><h2 className="d2">{c === 'CA' ? 'Canada: every province and territory' : 'United States: every state'}</h2>
              <ul className="linklist">{head && <li><Link prefetch={false} className="link" href={partnerPath(main, head.slug)}>All of {head.name}</Link></li>}
                {list.filter((r) => r.kind === 'province').map((r) => <li key={r.slug}><Link prefetch={false} className="link" href={partnerPath(main, r.slug)}>{r.name}</Link></li>)}</ul></div>
          ) : null;
        })}
      </div></section>
    </div>
  );
}
