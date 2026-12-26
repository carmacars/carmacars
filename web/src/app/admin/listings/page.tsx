import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { Act } from '@/features/admin/Act';
import { Badge, Card, PageHead, Table, t } from '@/features/admin/ui';
import { door } from '@/server/door';
import { ProgressCell, type Progress } from '@/features/listing/ListingProgress';
import { NeedCell, type NeedRow } from '@/features/listing/PhotosNeeded';
import { CarCell } from '@/features/admin/revamp/CarCell';
import { carPhotos } from '@/server/car-photos';
import { ShowroomAll } from '@/features/listing/Showroom';
import { PhoneFold, PhoneRows, type PhonePill } from '@/features/phone/Phone';
import { carPics } from '@/server/car-pics';
import { PhotoStandard } from '@/features/listing/PhotoStandard';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Listings', path: '/admin/listings', noindex: true, description: 'Listing intake and review.' });

type I = { id: string; vehicle_id: string; vehicle_name: string; plate: string | null; state: string; reason: string | null; started_role: string; started_by_name: string | null; photos: number; listing_status: string | null; updated_at: string; review_required: boolean };

// The listing pipeline's queue (09-listing-pipeline.md): drafts waiting for review first, then failures.
export default async function Listings() {
  const { read, user } = await page('/admin/listings');
  const rows = await read<I[]>('listings');
  const photos = await carPhotos(rows);
  const prog = rows.length ? await door<Record<string, Progress>>(user.id, 'ops_read', 'listing_progress', { intakes: rows.map((r) => r.id) }) : {};
  // R23 (0236): the real cars still on sample photos, with their handover photos
  const need = await door<{ required: number; cars: NeedRow[] }>(user.id, 'ops_read', 'photos_needed').catch(() => ({ required: 0, cars: [] as NeedRow[] }));
  const samples = new Set(((await door<Array<{ vehicle_id: string }>>(user.id, 'ops_read', 'vehicles_using_samples').catch(() => [])) ?? []).map((x) => x.vehicle_id));
  const pics = await carPics([...rows, ...need.cars]);
  const pill = (r: I): PhonePill => ({ label: r.state === 'needs_review' ? 'Needs review' : r.state.charAt(0).toUpperCase() + r.state.slice(1).replace(/_/g, ' '), tone: r.state === 'failed' ? 'red' : r.state === 'needs_review' ? 'warn' : r.state === 'published' ? 'ok' : 'grey' });
  return (
    <>
      <PageHead title="Listings" kicker={`${rows.filter((r) => r.state === 'needs_review').length} waiting for review`}>
        {/* r35 (1050): every failed photo made again by the retry job, a few each run */}
        {rows.some((r) => r.state === 'failed') && <Act ops action="photo_retry_failed" payload={{ all: true }} label="Retry failed photos" testId="retry-failed-all" confirm="Make every failed photo again? They are redone a few at a time over the next minutes." done="Queued. The failed photos are made again a few at a time." />}
        {/* r38 (2372): the failed and stuck photo steps made again in the Worker, the image service not asked */}
        {rows.some((r) => r.state === 'failed' || r.state === 'processing_photos') && <Act action="listing_photos_reprocess_local" label="Process photos without the resize service" testId="photos-local-all"
          confirm="Make every failed or stuck photo again without the image service? Sizes are made here; a photo whose background cannot be replaced now goes on the site as taken, flagged to redo later." done="Queued. The photos are made again over the next minutes." />}
        <Act action="listing_start" label="Start a listing" variant="primary" fields={[{ name: 'plate', label: 'Plate', type: 'text' }, { name: 'vin', label: 'or VIN', type: 'vin' }, { name: 'colour', label: 'Colour', type: 'text' }, { name: 'odometer_km', label: 'Odometer (km)', type: 'number' }]} go="/admin/listings/{intake_id}" />
      </PageHead>
      <PhoneRows testId="listings" rows={rows.map((r) => ({ id: r.id, href: `/admin/listings/${r.id}`, title: r.vehicle_name, sub: [r.plate, r.reason].filter(Boolean).join(' · ') || null, pic: pics[r.vehicle_id] ?? null,
        right: String(r.photos), rightSub: 'photos', pills: [pill(r), ...(samples.has(r.vehicle_id) ? [{ label: 'Sample photos' }] : [])] }))}>
      <Table<I> list="admin-listings" order="To do: the ones to review or fix first" testId="listings" caption="Listing intakes" rows={rows} empty="No listings in progress." cols={[
        { key: 'vehicle_name', label: 'Vehicle', render: (r) => <Link prefetch={false} className="link" href={`/admin/listings/${r.id}`}><CarCell name={r.vehicle_name} photo={photos[String(r.vehicle_id)]} sub={r.plate} /></Link> },
        { key: 'plate', label: 'Plate' }, { key: 'state', label: 'State', render: (r) => <Badge s={r.state} /> },
        { key: 'photos', label: 'Photos', render: (r) => samples.has(r.vehicle_id) ? <span data-testid="listing-using-samples">{r.photos} <Badge s="needs_review">Using sample photos</Badge></span> : String(r.photos) }, { key: 'progress', label: 'Work done', render: (r) => <ProgressCell p={prog[r.id]} /> }, { key: 'listing_status', label: 'Listing', render: (r) => r.listing_status ? <Badge s={r.listing_status} /> : null },
        { key: 'started', label: 'Started by', render: (r) => `${r.started_by_name ?? ''} (${r.started_role})` }, { key: 'reason', label: 'Note', className: 'wrap', render: (r) => <>{r.reason}{r.state === 'failed' ? <> <Act ops action="photo_retry_failed" payload={{ intake: r.id }} label="Retry failed photos" variant="quiet" testId={`retry-failed-${r.id}`} done="Queued. Its failed photos are made again a few at a time." /></> : null}</> },
        { key: 'updated_at', label: 'Updated', render: (r) => t(r.updated_at) }
      ]} />
      </PhoneRows>
      {/* r35 (0990): every car's outside photos into the showroom at once */}
      {/* r45 (2842): the photo standard of every car */}
      <PhoneFold title="Photo standard" icon="camera" hint="Studio views made for every car"><Card title="Photo standard" testId="photo-standard-card"><PhotoStandard /></Card></PhoneFold>
      <PhoneFold title="Showroom photos" icon="star" hint="Every outside photo in the showroom"><Card title="Showroom photos" testId="showroom-card"><ShowroomAll /></Card></PhoneFold>
      <PhoneFold title="Cars on sample photos" icon="car" count={need.cars.length} hint="Real cars waiting for their own">
      <Card title={`Cars on sample photos (${need.cars.length})`} testId="photos-needed">
        <p className="small">Real cars whose page still shows sample photos. Use handover photos where there are some.</p>
        <Table<NeedRow & Record<string, unknown>> order="the next handover first" rows={need.cars as Array<NeedRow & Record<string, unknown>>} rowKey={(r) => r.vehicle_id} empty="Every real car has its own photos."
          cols={[{ key: 'name', label: 'Car', render: (r) => <Link prefetch={false} className="link" href={`/admin/vehicles/${r.vehicle_id}`}>{r.name}{r.fleet_number ? ` (${r.fleet_number})` : ''}</Link> },
            { key: 'status', label: 'Status', render: (r) => <Badge s={r.status} /> },
            { key: 'handover_at', label: 'Newest handover photos', render: (r) => (r.handover_at ? `${t(r.handover_at)}: ${r.handover_shots} shots` : 'None') },
            { key: 'act', label: '', render: (r) => <NeedCell r={r} /> }]} />
      </Card>
      </PhoneFold>
    </>
  );
}
