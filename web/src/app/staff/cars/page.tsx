import Link from '@/components/Link';
import { DateInput } from '@/components/DateInput';
import { pageMeta } from '@/features/seo/meta';
import { vaPage } from '@/server/va';
import { door } from '@/server/door';
import { torontoInstant } from '@/lib/dates';
import { Card, PageHead, Search, Table } from '@/features/admin/ui';
import { SUPPLY_FILTERS, SUPPLY_LABEL, filterBySupply, supplyFilter, type SupplyGroup } from '@/features/partner/supply';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Find a car', path: '/staff/cars', noindex: true, description: 'Find a car by its car code, plate, VIN or name.' });

type Found = { vehicle_id: string; car_code: string; name: string; plate: string | null; status: string; is_sample: boolean; path: string | null };
type AvailCar = { id: string; name: string; plate: string | null; car_code: string | null; free: boolean | null; daily_rate_cents: number | null; supply_group?: SupplyGroup; price_on_request?: boolean; price_note?: string | null };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

// "Find a car" (migration 0079): renters quote the car code shown on the car's page (CC-7F3A); every assistant finds the
// car by it, or by the plate, VIN or name. REQ-666 (migration 5700): Sales and customer service also see the available
// cars, free for their dates, filtered by whose they are: our own, 01 Motors or another partner.
export default async function FindCar({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { read, fn, user } = await vaPage('/staff/cars');
  const opens = fn === 'fleet' || fn === 'cs';
  const q = (sp.q ?? '').trim();
  const found = q.length >= 3 ? await read<Found[]>('find_car', { q }).catch(() => [] as Found[]) : [];
  const offers = fn === 'cs' || fn === 'sales';
  const src = supplyFilter(sp.src);
  const from = sp.from && DAY.test(sp.from) ? sp.from : '';
  const to = sp.to && DAY.test(sp.to) ? sp.to : '';
  const dated = !!from && !!to && to > from;
  const avail = offers && q.length < 3
    ? await door<{ cars: AvailCar[] }>(user.id, 'ops_read', 'offer_form', dated ? { pickup_at: torontoInstant(from, '10:00'), return_at: torontoInstant(to, '10:00') } : {}).catch(() => ({ cars: [] as AvailCar[] }))
    : { cars: [] as AvailCar[] };
  const shown = filterBySupply(avail.cars, src).filter((c) => !dated || c.free !== false);
  const chip = (k: string) => `/staff/cars?${new URLSearchParams({ ...(k === 'all' ? {} : { src: k }), ...(from ? { from } : {}), ...(to ? { to } : {}) }).toString()}`;
  return (<>
    <PageHead title="Find a car"><Search action="/staff/cars" value={q} placeholder="Car code (CC-7F3A), plate, VIN or name" />
      <Link prefetch={false} className="btn btn--ghost btn--sm" href="/staff/fleet/map" data-testid="car-map-link">Car map</Link>
      {opens && <Link prefetch={false} className="btn btn--ghost btn--sm" href="/staff/ownership-documents" data-testid="registrations-link">Upload registrations</Link>}
      {fn === 'fleet' && <Link prefetch={false} className="btn btn--ghost btn--sm" href="/staff/vehicles/incident-cards" data-testid="incident-cards-link">Incident cards</Link>}</PageHead>
    {q && q.length < 3 && <p className="small muted">Type at least 3 characters.</p>}
    {offers && q.length < 3 && <Card title="Available cars" testId="available-cars">
      <nav className="adm-filters" aria-label="Whose car" data-testid="supply-filter">
        {SUPPLY_FILTERS.map((x) => <Link key={x.key} prefetch={false} className={`btn btn--sm ${src === x.key ? 'btn--primary' : 'btn--ghost'}`} aria-current={src === x.key ? 'true' : undefined} href={chip(x.key)}>{x.label}</Link>)}
      </nav>
      <form action="/staff/cars" className="adm-filters">
        {src !== 'all' && <input type="hidden" name="src" value={src} />}
        <label className="field"><span className="label">From</span><DateInput className="input" type="date" name="from" defaultValue={from} /></label>
        <label className="field"><span className="label">To</span><DateInput className="input" type="date" name="to" defaultValue={to} /></label>
        <button className="btn btn--ghost btn--sm" type="submit">Show free cars</button>
      </form>
      <p className="small muted">{dated ? `${shown.length} cars free from ${from} to ${to}.` : 'Pick dates to see only the cars that are free.'} For a partner car, ask the partner if it is free before you promise it.</p>
      <Table order="cars that are free, by kind and price" rows={shown as unknown as Array<Record<string, unknown>>} empty="No cars match." testId="available-cars-table" cols={[
        { key: 'name', label: 'Car' }, { key: 'supply_group', label: 'Whose', render: (r) => SUPPLY_LABEL[(r.supply_group as SupplyGroup | undefined) ?? 'ours'] },
        { key: 'daily_rate_cents', label: 'Daily rate', render: (r) => (r.price_on_request ? `Price on request${r.price_note ? ` (${r.price_note})` : ''}` : r.daily_rate_cents ? `$${(Number(r.daily_rate_cents) / 100).toFixed(0)}` : 'none') },
        { key: 'offer', label: '', render: (r) => <Link prefetch={false} className="btn btn--ghost btn--sm" href={`/staff/offers/new?car=${String(r.id)}${dated ? `&from=${from}&to=${to}` : ''}`}>Send an offer</Link> }]} />
    </Card>}
    {q.length >= 3 && <Card title="Cars" testId="car-matches"><Table order="cars found by the search" rows={found as unknown as Array<Record<string, unknown>>} empty="No car matches." cols={[
      { key: 'car_code', label: 'Car code' }, { key: 'name', label: 'Car', render: (r) => opens ? <Link prefetch={false} className="link" href={`/staff/vehicles/${String(r.vehicle_id)}`}>{String(r.name)}</Link> : String(r.name) },
      { key: 'plate', label: 'Plate' }, { key: 'status', label: 'Status', render: (r) => `${String(r.status).replace(/_/g, ' ')}${r.is_sample ? ' (example car)' : ''}` },
      { key: 'path', label: 'On the site', render: (r) => r.path ? <a className="link" href={String(r.path)}>{String(r.path)}</a> : 'Not on the site' },
      ...(fn === 'cs' || fn === 'sales' ? [{ key: 'offer', label: '', render: (r: Record<string, unknown>) => r.is_sample ? null : <Link prefetch={false} className="btn btn--ghost btn--sm" href={`/staff/offers/new?car=${String(r.vehicle_id)}`} data-testid="offer-this-car">Send an offer</Link> }] : [])]} /></Card>}
  </>);
}
