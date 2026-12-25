import { pageMeta } from '@/features/seo/meta';
import { door, requireStaff } from '@/server/door';
import { CameraTab } from '@/features/field-portal/CameraTab';
import { FieldTray } from '@/features/field-portal/FieldTray';
import { SegTabs } from '@/components/ui';
import { fieldTray } from '@/server/field-tray';
import { safeToday, type Today } from '@/features/field-portal/model';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Camera', path: '/staff/field/camera', noindex: true, description: 'Take check-in and check-out photos in the portal, tagged to the booking.' });

// 6416 (REQ-953): the Camera tab. The bookings on today's list are offered; any other booking number can be typed.
// 7591: a second tab, Unsorted, holds the photos taken with no booking chosen until someone puts them on one.
export default async function FieldCamera({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { user } = await requireStaff('field', '/staff/field/camera');
  const todayIso = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto' }).format(new Date());
  const [raw, tray, sp] = await Promise.all([door<Today>(user.id, 'field_read', 'today', {}).catch(() => null), fieldTray(user.id), searchParams]);
  const unsorted = sp.tab === 'unsorted';
  const t = safeToday(raw, todayIso);
  const seen = new Set<string>();
  const bookings = t.cards.filter((c) => c.booking).flatMap((c) => {
    if (seen.has(c.booking!.id)) return [];
    seen.add(c.booking!.id);
    return [{ id: c.booking!.id, number: c.booking!.number, label: `${c.booking!.number}, ${c.vehicle.name}${c.vehicle.plate ? ` ${c.vehicle.plate}` : ''}` }];
  });
  return (
    <>
      <header className="fd-home"><h1 className="fd-home__h">Camera</h1><p className="fd-home__sub">Saved to the booking, not to your camera roll.</p></header>
      <SegTabs label="Camera" testId="camera-tabs" current={unsorted ? '/staff/field/camera?tab=unsorted' : '/staff/field/camera'}
        items={[{ href: '/staff/field/camera', label: 'Take photos' }, { href: '/staff/field/camera?tab=unsorted', label: 'Unsorted', count: tray?.total ?? 0 }]} />
      {unsorted ? (tray ? <FieldTray tray={tray} bookings={bookings} /> : <p className="alert alert--error" role="alert"><span>The unsorted photos did not load. Reload the page.</span></p>) : <CameraTab bookings={bookings} />}
    </>
  );
}
