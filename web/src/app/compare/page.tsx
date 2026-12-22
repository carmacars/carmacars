import { SitePageHead } from '@/components/Blocks';
import { COMPARE } from '@/features/site-pages/seo-copy';
import { CompareCars } from '@/features/car-lists/CarLists';
import { pageMeta } from '@/features/seo/meta';
import { getClasses, getFleet } from '@/lib/site';

export const revalidate = 3600;
export const metadata = pageMeta({ title: 'Compare cars', path: '/compare', noindex: true, description: 'Up to 4 cars side by side: price, deposit, seats and gearbox.' });

// Compare up to 4 cars (REQ-658): the cars are chosen in this browser; the page draws them from the fleet.
export default async function Compare() {
  const [fleet, classes] = await Promise.all([getFleet(), getClasses()]);
  const labels = Object.fromEntries(classes.map((c) => [c.code, c.label]));
  return (
    <div className="p-fleet" data-page="compare">
      <SitePageHead trail={[['Home', '/'], ['Compare cars']]} h1={COMPARE.h1} lead={COMPARE.lead} />
      <section className="section--tight"><div className="wrap"><CompareCars cars={fleet} labels={labels} /></div></section>
    </div>
  );
}
