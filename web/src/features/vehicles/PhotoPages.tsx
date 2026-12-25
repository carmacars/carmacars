import Link from '@/components/Link';
import { Card, Table } from '@/features/admin/ui';
import { sentence } from '@/features/admin/words';

// REQ-108 (5814): the every-page photo check. Every published page and car has a real or approved photo; this card lists
// what has none (app.photo_page_check): sitemap pages with no image, cars on the built-in body type picture or the sample photos, model
// pages with no licensed photo, and the kinds of place or service page with no generic photo.
export type PhotoPagesData = { pages: number; pages_without: number; pages_list: Array<{ path: string; kind: string }>;
  cars: number; cars_without: number; cars_sample: number; cars_list: Array<{ vehicle_id: string; slug: string | null; name: string; state: 'none' | 'sample' }>;
  models: number; models_without: number; popular_missing: string[]; slots_without: string[] };

export function photoPagesLine(d: PhotoPagesData): string {
  const bad = d.pages_without + d.cars_without;
  return bad === 0 && d.cars_sample === 0 && d.slots_without.length === 0
    ? `Every published page (${d.pages}) and car (${d.cars}) has a photo.`
    : `${d.pages - d.pages_without} of ${d.pages} pages and ${d.cars - d.cars_without - d.cars_sample} of ${d.cars} cars have a real or licensed photo; ${d.cars_sample} car${d.cars_sample === 1 ? '' : 's'} on sample photos.`;
}

export function PhotoPages({ d }: { d: PhotoPagesData }) {
  return (
    <Card title="Every page's photo" testId="photo-pages" tone={d.pages_without + d.cars_without > 0 ? 'warn' : undefined}>
      <p className="small" data-testid="photo-pages-line"><b>{photoPagesLine(d)}</b></p>
      <p className="small muted">Model pages with a licensed photo: <span className="tnum">{d.models - d.models_without}</span> of <span className="tnum">{d.models}</span> (the rest show the studio drawing).
        {d.slots_without.length ? ` Place and service pages with no licensed photo: ${d.slots_without.map((x) => x.replace(/_/g, ' ')).join(', ')}.` : ' Every kind of place and service page has a licensed photo.'}
        {' '}Photos found by the photo run keep their author and licence, and the page shows the credit under the photo.</p>
      <Table order="cars by name" caption="Cars without a real photo" testId="photo-pages-cars" rows={d.cars_list as unknown as Record<string, unknown>[]} rowKey={(r) => String(r.vehicle_id)}
        empty="Every published car shows its own photos." cols={[
          { key: 'name', label: 'Car' }, { key: 'state', label: 'Shows', render: (r) => (r.state === 'none' ? 'Built-in body type picture' : 'Sample photos') },
          { key: 'act', label: 'Next', render: (r) => <Link prefetch={false} className="link small" href={`/admin/vehicles/${String(r.vehicle_id)}?tab=listing`}>Add photos</Link> }]} />
      <Table order="pages by address" caption="Pages without a photo" testId="photo-pages-pages" rows={d.pages_list as unknown as Record<string, unknown>[]} rowKey={(r) => String(r.path)}
        empty="Every page in the sitemaps has a photo." cols={[{ key: 'path', label: 'Page', render: (r) => <a className="link small" href={String(r.path)}>{String(r.path)}</a> }, { key: 'kind', label: 'Kind', render: (r) => sentence(r.kind) }]} />
    </Card>
  );
}
