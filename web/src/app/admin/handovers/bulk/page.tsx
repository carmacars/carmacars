import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { PageHead } from '@/features/admin/ui';
import { BulkPhotos } from '@/features/handover/BulkPhotos';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Upload many photos', path: '/admin/handovers/bulk', noindex: true, description: 'Upload check-in and check-out photos in bulk; each is matched to its booking by the time it was taken.' });

// 6415: bulk upload of check-in and check-out photos, matched to bookings by capture time.
export default async function AdminBulkPhotos() {
  await page('/admin/handovers/bulk');
  return (<><PageHead title="Upload many photos" kicker="Bookings" purpose="Pick the photos once. Each is matched to a check-in or check-out by the time it was taken." /><BulkPhotos refresh={['/admin/handovers']} /></>);
}
