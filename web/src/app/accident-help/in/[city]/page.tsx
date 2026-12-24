import { notFound } from 'next/navigation';
import { AccidentHelpPage } from '@/features/accident-help/AccidentHelpPage';
import { ACCIDENT_CITIES, ACCIDENT_HUB, HUB_TITLE, cityLead, cityPath, cityTitle, findCity } from '@/features/accident-help/content';
import { seoMeta, type Trail } from '@/features/seo/meta';

export const revalidate = 3600;
// dynamicParams stays on: with it off, a page the server cache dropped could not be rebuilt and answered 404 (Dec 5, CI link check); an unknown address still answers notFound()
type Params = { params: Promise<{ city: string }> };
export const generateStaticParams = () => ACCIDENT_CITIES.map((c) => ({ city: c.slug }));

export async function generateMetadata({ params }: Params) {
  const c = findCity((await params).city);
  if (!c) notFound();
  return seoMeta({ title: `${cityTitle(c.name)} | CarmaCars`, path: cityPath(c.slug), description: `Car accident in ${c.name}? Call 911 if anyone is hurt, then call CarmaCars first: we help with your claim, towing, repairs and a replacement car.` });
}

export default async function Page({ params }: Params) {
  const c = findCity((await params).city);
  if (!c) notFound();
  const trail: Trail = [['Home', '/'], [HUB_TITLE, ACCIDENT_HUB], [`Car accident in ${c.name}`]];
  return <AccidentHelpPage h1={cityTitle(c.name)} lead={cityLead(c.name)} path={cityPath(c.slug)} trail={trail} crumbName={`What to do after a car accident in ${c.name}`} areaName={c.name} citySlug={c.slug} />;
}
