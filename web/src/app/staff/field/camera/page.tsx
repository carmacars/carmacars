import { pageMeta } from '@/features/seo/meta';
import { door, requireStaff } from '@/server/door';
import { CameraTab } from '@/features/field-portal/CameraTab';
import { safeToday, type Today } from '@/features/field-portal/model';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Camera', path: '/staff/field/camera', noindex: true, description: 'Take check-in and check-out photos in the portal, tagged to the booking.' });

// 6416 (REQ-953): the Camera tab. The bookings on today's list are offered; any other booking number can be typed.
export default async function FieldCamera() {
  const { user } = await requireStaff('field', '/staff/field/camera');
  const todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto' }).format(new Date());
  const raw = await door<Today>(user.id, 'field_read', 'today', {}).catch(() => null);
  const t = safeToday(raw, todayIso);
  const seen = new Set<string>();
  const bookings = t.cards.filter((c) => c.booking).flatMap((c) => {
    if (seen.has(c.booking!.id)) return [];
    seen.add(c.booking!.id);
    return [{ id: c.booking!.id, number: c.booking!.number, label: `${c.booking!.number}, ${c.vehicle.name}${c.vehicle.plate ? ` ${c.vehicle.plate}` : ''}` }];
  });
  return (
    <>
      <header className="fd-home"><h1 className="fd-home__h">Camera</h1><p className="fd-home__sub">Take the photos here. They are saved to the booking, not to your phone.</p></header>
      <CameraTab bookings={bookings} />
    </>
  );
}
