import { notFound } from 'next/navigation';
import { AccidentHelpPage } from '@/features/accident-help/AccidentHelpPage';
import { ACCIDENT_HUB, ACCIDENT_INSURERS, HUB_TITLE, findInsurer, insurerLead, insurerPath, insurerTitle } from '@/features/accident-help/content';
import { seoMeta, type Trail } from '@/features/seo/meta';

export const revalidate = 3600;
export const dynamicParams = false;
type Params = { params: Promise<{ insurer: string }> };
export const generateStaticParams = () => ACCIDENT_INSURERS.map((i) => ({ insurer: i.slug }));

export async function generateMetadata({ params }: Params) {
  const i = findInsurer((await params).insurer);
  if (!i) notFound();
  return seoMeta({ title: `${insurerTitle(i.name)} | CarmaCars`, path: insurerPath(i.slug), description: `Insured with ${i.name} and in an accident? Call 911 if anyone is hurt, tell ${i.name} within seven days, and call CarmaCars first for towing, repairs and a replacement car.` });
}

export default async function Page({ params }: Params) {
  const i = findInsurer((await params).insurer);
  if (!i) notFound();
  const trail: Trail = [['Home', '/'], [HUB_TITLE, ACCIDENT_HUB], [`${i.name} accident claim`]];
  return <AccidentHelpPage h1={insurerTitle(i.name)} lead={insurerLead(i.name)} path={insurerPath(i.slug)} trail={trail} crumbName={`What to do after a car accident when insured with ${i.name}`} />;
}
