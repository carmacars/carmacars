import { SitePageHead } from '@/components/Blocks';
import { SavedCars } from '@/features/car-lists/CarLists';
import { FLEET } from '@/features/fleet/fleet-copy';
import { pageMeta } from '@/features/seo/meta';
import { getClasses, getFleet } from '@/lib/site';

export const revalidate = 3600;
export const metadata = pageMeta({ title: 'Saved cars', path: '/saved', noindex: true, description: 'The cars you saved and the cars you looked at, kept on this device.' });

// Saved cars and Recently viewed (REQ-658): kept in this browser only; the page draws them from the fleet.
export default async function Saved() {
  const [fleet, classes] = await Promise.all([getFleet(), getClasses()]);
  const labels = Object.fromEntries(classes.map((c) => [c.code, c.label]));
  return (
    <div className="p-fleet" data-page="saved">
      <SitePageHead trail={[['Home', '/'], ['Saved cars']]} h1={FLEET.savedH1} lead={FLEET.savedLead} />
      <section className="section--tight"><div className="wrap"><SavedCars cars={fleet} labels={labels} /></div></section>
    </div>
  );
}
