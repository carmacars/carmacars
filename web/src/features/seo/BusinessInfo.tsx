import Link from '@/components/Link';
import { getSeoLinks } from './data';
import { napAddress } from './business';
import { getFacts, getSettings, getTokensLite } from '@/lib/site';
import '@/styles/seo.css';
import { businessInfoRows, coreLinks, CORE_PLACES, CORE_USES, type BusinessInfoIn } from './landing-ld';

// REQ-170 (the owner, Nov 28 19:57: "make the seo pages much more full with info and include all our business info and
// our offerings"): one block on every search page template with the business name, address, phone, hours, the area
// served, the page's live prices, who can rent and how to book, then the ways to rent and the core cities, linked. The
// values are the ones the #business structured data prints (site settings, site facts); the links are the landing pages
// that exist. Reads only what the layout already read in this request (getSettings, getSeoLinks are per-request cached).
export async function BusinessInfo({ prices, bare = false }: { prices?: BusinessInfoIn['prices']; bare?: boolean }) {
  const [s, f, t, links] = await Promise.all([getSettings(), getFacts().catch(() => null), getTokensLite().catch(() => null), getSeoLinks().catch(() => [])]);
  const rows = businessInfoRows({ name: s.business?.name || s.brand_name, address: napAddress(s).line, phone: s.phone_display, email: s.public_email,
    hours: s.opening_hours_text, serviceArea: s.service_area, minAge: f?.min_renter_age ?? null, licence: t?.licence || null,
    prices: prices ? { monthDays: t?.monthDays ?? null, hst: t?.hst ?? null, ...prices } : undefined });
  const uses = coreLinks(links, CORE_USES, 'use');
  const places = coreLinks(links, CORE_PLACES, 'location');
  return (
    <section className={bare ? 'vp-sec' : 'car-sec'} aria-labelledby="h-biz" data-testid="business-info">
      <h2 className="d3" id="h-biz">About {s.brand_name}</h2>
      <table className="spec measure"><tbody>{rows.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>
        {k === 'Phone' && s.phone ? <a className="link" href={`tel:${s.phone}`}>{v}</a> : k === 'Email' ? <a className="link" href={`mailto:${v}`}>{v}</a> : v}
        {k === 'Address' && s.google_place_id ? <> <a className="link" href={`https://www.google.com/maps/place/?q=place_id:${s.google_place_id}`} rel="noopener">Directions</a></> : null}
      </td></tr>)}</tbody></table>
      {(uses.length > 0 || places.length > 0) && (
        <div className="landing__cols">
          {uses.length > 0 && <nav aria-label="Ways to rent"><h3 className="d4">Ways to rent</h3><ul className="linklist">
            {uses.map((l) => <li key={l.slug}><Link prefetch={false} className="link" href={l.path}>{l.name}</Link></li>)}
            <li><Link prefetch={false} className="link" href="/requirements">Requirements to rent</Link></li>
          </ul></nav>}
          {places.length > 0 && <nav aria-label="Car rental by city"><h3 className="d4">Car rental by city</h3><ul className="linklist">
            {places.map((l) => <li key={l.slug}><Link prefetch={false} className="link" href={l.path}>{`Car rental in ${l.name.replace(/ \(.*\)$/, '')}`}</Link></li>)}
          </ul></nav>}
        </div>
      )}
    </section>
  );
}
