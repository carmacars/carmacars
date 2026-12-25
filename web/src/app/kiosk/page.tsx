import { redirect } from 'next/navigation';
import { getClasses, getFacts, getFleet } from '@/lib/site';
import { pageMeta } from '@/features/seo/meta';
import { currentUser } from '@/server/portal/data';
import { rolesOf } from '@/server/door';
import { kioskPass } from '@/server/kiosk';
import { wizardProps } from '@/features/booking/wizard-props';
import { listCar } from '@/features/fleet/list-car';
import { KioskFlow } from '@/features/kiosk/KioskFlow';
import { StartPanel } from '@/features/kiosk/StartPanel';

export const dynamic = 'force-dynamic';
export const metadata = { ...pageMeta({ title: 'Request to book', path: '/kiosk', noindex: true, description: 'The request form for a customer who is in the shop.' }), manifest: '/kiosk/manifest.webmanifest' };

// REQ-574 (owner, Dec 4): "a customer-facing tablet screen if a customer wants to pick a car on a device and do everything
// on a device". REQ-1306: a staff member starts the mode here; the device is then signed out and shows the customer's own
// request flow, the same car list and form as the website, until a staff member signs in again and leaves it.
export default async function Kiosk() {
  const [user, pass] = await Promise.all([currentUser(), kioskPass()]);
  if (user) {
    const roles = await rolesOf(user.id);
    if (roles.admin || roles.va) return <StartPanel on={!!pass} back={roles.admin ? '/admin/in-person' : '/staff/in-person'} />;
    // someone without a staff role starts nothing; on a tablet in the mode their sign-in is dropped (KioskFlow)
    if (!pass) redirect('/');
  }
  if (!pass) redirect(`/sign-in?next=${encodeURIComponent('/kiosk')}`);
  const [wizard, fleet, classes, facts] = await Promise.all([wizardProps(null), getFleet(), getClasses(), getFacts()]);
  return <KioskFlow signedIn={!!user} wizard={wizard} fleet={{ cars: fleet.map(listCar), labels: Object.fromEntries(classes.map((c) => [c.code, c.label])),
    classes: classes.map((c) => c.code).filter((code) => fleet.some((car) => car.classes.includes(code))), maxDays: facts.max_rental_days }} />;
}
