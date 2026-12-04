import Link from '@/components/Link';
import { notFound } from 'next/navigation';
import { Card, PageHead, Table } from '@/features/admin/ui';
import { DriveImport } from '@/features/drive-import/DriveImport';
import type { RunRow } from '@/features/drive-import/types';
import type { PageCtx } from '@/features/shared-pages/context';
import { listingCan, portalBase } from '@/features/shared-pages/viewer';

type Unmatched = { folders: Array<{ import: string; folder: string; path: string; photos: number; why: string; link: string | null }>;
  files: Array<{ import: string; name: string; path: string; state: string; car: string | null; why: string }> };

// Cars > Import photos from Drive (release 33, migration 0760): one page for Admin and for Fleet and customer service staff.
// Paste the link of a public Drive folder (a top folder, one folder per make, then per car): each folder with photos is matched
// to a car on the platform, the table is confirmed here, and the photos go through the listing upload as staff uploads do.
export async function DriveImportPage({ ctx }: { ctx: PageCtx }) {
  if (!listingCan(ctx.viewer)) notFound();
  const portal = portalBase(ctx.viewer);
  const [runs, un] = await Promise.all([ctx.ops<RunRow[]>('drive_import_list', { vehicle: null }).catch(() => [] as RunRow[]),
    ctx.ops<Unmatched>('drive_import_unmatched').catch(() => null)]);
  return (
    <>
      <PageHead title="Import photos from Drive"
        kicker={<><Link prefetch={false} className="link" href={`${portal}/listings`}>Listings</Link></>}
        purpose="Paste a public Google Drive folder link. Each car's folder is matched to a car on the platform; confirm the table, and the photos are added to each car's listing." />
      <DriveImport runs={runs} refresh={[`${portal}/listings`]} />
      {/* REQ-001 (5812): every photo the owner gave is on a car, or listed here with why */}
      {un && <Card title={`Photos on no car (${un.folders.reduce((n, f) => n + f.photos, 0) + un.files.length})`} testId="drive-unmatched">
        <p className="small muted">Folders that were not matched to a car or were left out, and photos that were skipped or failed. Match a folder by pasting its link again above. Photos from a laptop or a chat are added in each car&apos;s listing (Add photos) or by putting them in a Drive folder first.</p>
        <Table caption="Folders not on a car" testId="drive-unmatched-folders" rows={un.folders as unknown as Record<string, unknown>[]} rowKey={(r) => String(r.folder)}
          empty="Every folder with photos is on a car." cols={[
            { key: 'path', label: 'Folder' }, { key: 'photos', label: 'Photos', num: true }, { key: 'why', label: 'Why' },
            { key: 'link', label: 'Drive', render: (r) => r.link ? <a className="link small" href={String(r.link)} target="_blank" rel="noreferrer">Open the link</a> : '' }]} />
        <Table caption="Photos skipped or failed" testId="drive-unmatched-files" rows={un.files as unknown as Record<string, unknown>[]} rowKey={(r, i) => `${String(r.import)}-${i}`}
          empty="No photo was skipped or failed." cols={[
            { key: 'name', label: 'Photo' }, { key: 'path', label: 'Folder' }, { key: 'car', label: 'Car' }, { key: 'why', label: 'Why' }]} />
      </Card>}
    </>
  );
}
