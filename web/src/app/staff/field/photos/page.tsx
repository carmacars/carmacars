import { pageMeta } from '@/features/seo/meta';
import { requireStaff } from '@/server/door';
import { BulkPhotos } from '@/features/handover/BulkPhotos';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Upload many photos', path: '/staff/field/photos', noindex: true, description: 'Upload check-in and check-out photos from the camera roll; each is matched to its booking by the time it was taken.' });

// 6415: the field person's bulk upload from the camera roll.
export default async function FieldBulkPhotos() {
  await requireStaff('field', '/staff/field/photos');
  return (
    <>
      <header className="fd-home"><h1 className="fd-home__h">Upload many photos</h1><p className="fd-home__sub">Pick the photos once. Each is matched to a check-in or check-out by the time it was taken.</p></header>
      <BulkPhotos refresh={['/staff/field']} />
    </>
  );
}
