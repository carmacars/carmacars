import { listOrder } from '@/server/list-sorts';
import Link from '@/components/Link';
import type { AdminPage } from '@/server/admin/api';
import { Act } from '@/features/admin/Act';
import { $, Badge, BookingLink, Card, PageHead, Table, t, label } from '@/features/admin/ui';
import { CarCell } from '@/features/admin/revamp/CarCell';
import { carPhotos } from '@/server/car-photos';
import { carPics } from '@/server/car-pics';
import { PhoneTop, PhoneWork } from '@/features/phone/Work';
import { statePill } from '@/features/money/phone-money';

type R = Record<string, unknown>;

// Bookings > Damage and claims > Incidents and Claims (r27: tabs of Damage and claims, /admin/incidents redirects; an
// incident keeps its own page).
export async function Incidents({ ctx: { list }, tab, sort, cars }: { ctx: AdminPage; sort?: string; /** the cars the filter leaves (REQ-1356) */ cars: { vehicle_id?: string[] }; tab: 'incidents' | 'claims' }) {
  const vehicles = await list<{ id: string; make: string; model: string; plate: string | null }>('vehicles', { order: 'make', asc: true, limit: 500 });
  const head = (<><PageHead title={tab === 'claims' ? 'Claims' : 'Incidents'} purpose={tab === 'claims' ? 'Claims with an insurer, opened from an incident: status, damage, result and the settlement.' : 'Accidents, thefts, breakdowns and damage reported during a rental. Open one for its claim, photos and costs.'}><Act action="incident_open" label="Open an incident" variant="primary" go="/admin/incidents/{id}" fields={[
    { name: 'kind', label: 'Kind', type: 'select', required: true, options: ['accident', 'damage_found_later', 'damage_at_return', 'breakdown', 'theft', 'vandalism', 'late_return', 'non_return', 'tracker_tampering', 'impound', 'other'].map((k) => [k, label(k)] as [string, string]) },
    { name: 'vehicle', label: 'Vehicle', type: 'car', required: true, options: vehicles.rows.map((v) => [v.id, `${v.make} ${v.model} ${v.plate ?? ''}`]) },
    { name: 'details', label: 'Details (what, where, when, drivable)', type: 'json', value: { description: '', place: '', drivable: true } }]} /></PageHead>
</>);
  if (tab === 'claims') {
    const { rows } = await list('claims', { eq: cars, ...(await listOrder(sort, 'claims')), limit: 200 });
    const [photos, pics] = await Promise.all([carPhotos(rows), carPics(rows)]);
    const acts = (r: R) => <><Act action="claim_status" payload={{ id: r.id }} label="Status" fields={[{ name: 'status', label: 'New status', type: 'select', required: true, options: ['submitted', 'accepted', 'denied', 'in_repair', 'repaired', 'settling', 'total_loss', 'settlement_received', 'distributed', 'closed', 'withdrawn'].map((k) => [k, label(k)] as [string, string]) }, { name: 'reason', label: 'Reason (required to deny)' }]} refresh={['/admin/damages']} />
        {!r.settled_at && <Act action="claim_settle" payload={{ id: r.id }} label="Settle" confirm="Settle the claim: the result is split between the Owner and CarmaCars; a shareholder vehicle needs a second Admin." fields={[{ name: 'second_admin', label: 'Second Admin (user id, shareholder vehicles)' }]} refresh={['/admin/damages']} />}</>;
    const live = rows.filter((r) => !r.settled_at && !['closed', 'withdrawn', 'denied', 'distributed'].includes(String(r.status)));
    return (<><PhoneTop lead={live.length ? `${live.length} open ${live.length === 1 ? 'claim' : 'claims'}` : 'No open claims'} day={live.length ? `${$(live.reduce((n, r) => n + Number(r.damage_cost_cents ?? 0), 0))} of damage` : undefined}>{null}</PhoneTop>{head}<PhoneWork title="Claims" count={rows.length} testId="claims" empty={{ icon: 'shield', title: 'No claims' }} rows={rows.map((r) => ({ id: String(r.id), href: r.incident_id ? `/admin/incidents/${String(r.incident_id)}` : null, title: String(r.vehicle_name ?? 'Car'), sub: [r.claim_number, r.booking_number].filter(Boolean).join(' \u00b7 '), pic: pics[String(r.vehicle_id)] ?? null, right: r.damage_cost_cents === null || r.damage_cost_cents === undefined ? null : $(r.damage_cost_cents), rightSub: 'damage',
      note: r.owner_name ? `Owner: ${String(r.owner_name)}` : null, pills: [statePill(r.status), { label: label(r.path).replace(/^./, (c) => c.toUpperCase()) }, ...(r.result_cents === null || r.result_cents === undefined ? [] : [{ label: `Result ${$(r.result_cents)}` }])], act: acts(r) }))}><Card title="Claims"><Table<R> list="claims" testId="claims" rows={rows} empty="No claims. A claim is opened from an incident when the insurer is involved." cols={[{ key: 'claim_number', label: 'Claim' }, { key: 'path', label: 'Path', render: (r) => label(r.path) }, { key: 'status', label: 'Status', render: (r) => <Badge s={String(r.status)} /> }, { key: 'vehicle_name', label: 'Vehicle', render: (r) => <CarCell name={r.vehicle_name} photo={photos[String(r.vehicle_id)]} /> }, { key: 'owner_name', label: 'Owner' },
      { key: 'booking_number', label: 'Booking', render: (r) => <BookingLink n={r.booking_number} /> }, { key: 'damage_cost_cents', label: 'Damage', num: true, render: (r) => $(r.damage_cost_cents) }, { key: 'result_cents', label: 'Result', num: true, render: (r) => $(r.result_cents) },
      { key: 'act', label: 'Actions', render: (r) => <span className="adm-actions">{acts(r)}</span> }]} /></Card></PhoneWork></>);
  }
  const { rows } = await list('incidents', { eq: cars, ...(await listOrder(sort, 'incidents')), limit: 200 });
  const [photos, pics] = await Promise.all([carPhotos(rows), carPics(rows)]);
  const live = rows.filter((r) => !['closed', 'resolved'].includes(String(r.status))).length;
  return (<><PhoneTop lead={live ? `${live} open ${live === 1 ? 'incident' : 'incidents'}` : 'No open incidents'}>{null}</PhoneTop>{head}<PhoneWork title="Incidents" count={rows.length} testId="incidents" empty={{ icon: 'check', title: 'No incidents' }} rows={rows.map((r) => ({ id: String(r.id), href: `/admin/incidents/${String(r.id)}`, title: String(r.vehicle_name ?? 'Car'), sub: [label(r.kind).replace(/^./, (c) => c.toUpperCase()), r.incident_number].filter(Boolean).join(' \u00b7 '), pic: pics[String(r.vehicle_id)] ?? null,
    note: [t(r.occurred_at), r.booking_number].filter(Boolean).join(', ') || null, pills: [statePill(r.status), ...(r.drivable === false ? [{ label: 'Not drivable', tone: 'red' as const }] : r.drivable === true ? [{ label: 'Drivable', tone: 'ok' as const }] : [])] }))}><Card title="Incidents"><Table<R> list="incidents" testId="incidents" rows={rows} empty="No incidents." cols={[{ key: 'incident_number', label: 'Incident', render: (r) => <Link prefetch={false} className="link" href={`/admin/incidents/${String(r.id)}`}>{String(r.incident_number)}</Link> }, { key: 'kind', label: 'Kind', render: (r) => label(r.kind) },
    { key: 'status', label: 'Status', render: (r) => <Badge s={String(r.status)} /> }, { key: 'vehicle_name', label: 'Vehicle', render: (r) => <CarCell name={r.vehicle_name} photo={photos[String(r.vehicle_id)]} /> }, { key: 'booking_number', label: 'Booking', render: (r) => <BookingLink n={r.booking_number} /> }, { key: 'occurred_at', label: 'Happened', render: (r) => t(r.occurred_at) }, { key: 'drivable', label: 'Drivable' }]} /></Card></PhoneWork></>);
}
