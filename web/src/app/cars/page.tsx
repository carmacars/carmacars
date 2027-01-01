import { Suspense } from 'react';
import Link from '@/components/Link';
import { Crumbs } from '@/components/Crumbs';
import { JsonLd } from '@/components/JsonLd';
import { SlotCars } from '@/components/SlotCars';
import { FleetBrowser } from '@/features/fleet/FleetBrowser';
import { TypeRail } from '@/features/booking/TypeRail';
import { TYPE } from '@/features/booking/category';
import { carTypes } from '@/features/booking/wizard-props';
import { ListsBar } from '@/features/car-lists/CarLists';
import { listCar } from '@/features/fleet/list-car';
import { FLEET } from '@/features/fleet/fleet-copy';
import { breadcrumbLd, type Trail, seoMeta } from '@/features/seo/meta';
import { rpc } from '@/lib/db/repo';
import { fill, getClasses, getCutouts, getFacts, getFleet, getSettings, getTokens, siteUrl, slotPhoto } from '@/lib/site';

export const revalidate = 3600;
const trail: Trail = [['Home', '/'], ['Fleet']];

export async function generateMetadata() {
  const t = await getTokens();
  return seoMeta({
    title: fill('Cars to rent in {{city}} from {{minDaily}} a day | {{brand}}', t), path: '/cars',
    description: fill('Cars to rent in {{city}} from {{minDaily}} a day: economy, sedans, SUVs, vans, pickups, convertibles and luxury. Filter by type, seats and price, and check your dates.', t)
  });
}

export default async function Fleet() {
  const [types, s, f, t, fleet, classes, band, catalogMakes, fleetMakes] = await Promise.all([carTypes(), getSettings(), getFacts(), getTokens(), getFleet(), getClasses(), slotPhoto('fleet.band'),
    rpc('vehicle_makes', {}) as unknown as Promise<Array<{ slug: string; name: string; path: string; models: number }> | null>,
    // 0128: and the make pages of our cars' makes the catalog does not cover (/cars/bmw lists our BMW cars)
    (rpc('vehicle_fleet_makes', {}) as unknown as Promise<Array<{ slug: string; name: string; path: string; models: number }> | null>).catch(() => null)]);
  const makes = [...(catalogMakes ?? []), ...(fleetMakes ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const labels = Object.fromEntries(classes.map((c) => [c.code, c.label]));
  const used = classes.map((c) => c.code).filter((code) => fleet.some((car) => car.classes.includes(code)));
  return (
    <div className="p-fleet" data-page="fleet">
      <JsonLd graph={[breadcrumbLd(trail, '/cars'), { '@type': 'ItemList', name: `${s.brand_name} fleet`, itemListElement: fleet.map((c, i) => ({ '@type': 'ListItem', position: i + 1, url: `${siteUrl()}/cars/${c.slug}`, name: `${c.year ? `${c.year} ` : ''}${c.make} ${c.model}` })) }]} />
      <section className="page-head on-dark">
        <div className="wrap">
          <Crumbs trail={trail} />
          <h1 className="d1">{FLEET.h1(s.city)}</h1>
          <p className="lead muted">{FLEET.lead}</p>
        </div>
      </section>
      {types.some((x) => x.state !== 'none') && <section className="wrap type-pick" aria-labelledby="h-types"><h2 className="d4" id="h-types">{TYPE.h}</h2><TypeRail types={types} chips /></section>}
      <Suspense fallback={<div className="wrap section--tight"><ul className="fleet-grid fleet-grid--skeleton" aria-hidden="true">{Array.from({ length: 6 }, (_, i) => <li key={i}><div className="skeleton sk-img"></div></li>)}</ul></div>}>
        <FleetBrowser cars={fleet.map(listCar)} labels={labels} classes={used} maxDays={f.max_rental_days} gate={f.phone_gate ?? null} />
      </Suspense>
      <ListsBar />
      {/* every make's vehicle page (migration 0097): its models, years and trims, with our cars */}
      {(makes ?? []).length > 0 && (
        <section className="section--tight" aria-labelledby="h-makes" data-testid="fleet-makes">
          <div className="wrap"><h2 className="d3" id="h-makes">{FLEET.makes}</h2>
            <ul className="chips">{(makes ?? []).map((m) => <li key={m.slug}><Link prefetch={false} className="chip" href={m.path}>{m.name}</Link></li>)}</ul>
          </div>
        </section>
      )}
      <section className="band band--short on-dark" aria-label="Ask us">
        <div className="band__media photo fx-drift"><SlotCars slot="fleet.band" photo={band} cutouts={await getCutouts()} /></div>
        <div className="wrap band__inner"><div className="band__copy stack">
          <p className="eyebrow">{t.carma}</p><h2 className="d2">{FLEET.band}</h2>
          <p className="lead">{FLEET.bandLead}</p>
          <p><Link className="btn btn--light" href="/contact">{FLEET.askUs}</Link></p>
        </div></div>
      </section>
    </div>
  );
}
