import { notFound } from 'next/navigation';
import { AccidentHelpPage } from '@/features/accident-help/AccidentHelpPage';
import { ACCIDENT_HUB, ACCIDENT_INSURERS, HUB_TITLE, findInsurer, insurerLead, insurerPath, insurerTitle } from '@/features/accident-help/content';
import { seoMeta, type Trail } from '@/features/seo/meta';

export const revalidate = 3600;
// dynamicParams stays on: with it off, a page the server cache dropped could not be rebuilt and answered 404 (Dec 5, CI link check); an unknown address still answers notFound()
type Params = { params: Promise<{ insurer: string }> };
export const generateStaticParams = () => ACCIDENT_INSURERS.map((i) => ({ insurer: i.slug }));

export async function generateMetadata({ params }: Params) {
  const i = findInsurer((await params).insurer);
  if (!i) notFound();
  return seoMeta({ title: [`${insurerTitle(i.name)} | CarmaCars`, `${i.name} car accident claim in Ontario | CarmaCars`].find((t) => t.length <= 70)!, path: insurerPath(i.slug), description: `In an accident and insured with ${i.name}? Call 911 if hurt, tell ${i.name} within seven days, then call CarmaCars for towing, repairs and a car.` });
}

export default async function Page({ params }: Params) {
  const i = findInsurer((await params).insurer);
  if (!i) notFound();
  const trail: Trail = [['Home', '/'], [HUB_TITLE, ACCIDENT_HUB], [`${i.name} accident claim`]];
  return <AccidentHelpPage h1={insurerTitle(i.name)} lead={insurerLead(i.name)} path={insurerPath(i.slug)} trail={trail} crumbName={`What to do after a car accident when insured with ${i.name}`} />;
}
