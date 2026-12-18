import { notFound } from 'next/navigation';
import { AccidentHelpPage } from '@/features/accident-help/AccidentHelpPage';
import { ACCIDENT_HUB, ACCIDENT_SCENARIOS, HUB_TITLE, findScenario, scenarioLead, scenarioPath, scenarioTitle } from '@/features/accident-help/content';
import { seoMeta, type Trail } from '@/features/seo/meta';

export const revalidate = 3600;
type Params = { params: Promise<{ scenario: string }> };
export const generateStaticParams = () => ACCIDENT_SCENARIOS.map((x) => ({ scenario: x.slug }));

export async function generateMetadata({ params }: Params) {
  const x = findScenario((await params).scenario);
  if (!x) notFound();
  return seoMeta({ title: `${scenarioTitle(x.name)} | CarmaCars`, path: scenarioPath(x.slug), description: scenarioLead(x.lead).slice(0, 300) });
}

export default async function Page({ params }: Params) {
  const x = findScenario((await params).scenario);
  if (!x) notFound();
  const trail: Trail = [['Home', '/'], [HUB_TITLE, ACCIDENT_HUB], [`Car accident: ${x.name}`]];
  return <AccidentHelpPage h1={scenarioTitle(x.name)} lead={scenarioLead(x.lead)} path={scenarioPath(x.slug)} trail={trail} extra={x.extra} crumbName={`What to do after a car accident: ${x.name}`} />;
}
