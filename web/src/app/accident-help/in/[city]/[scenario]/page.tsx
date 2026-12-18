import { notFound } from 'next/navigation';
import { AccidentHelpPage } from '@/features/accident-help/AccidentHelpPage';
import { ACCIDENT_CITIES, ACCIDENT_HUB, ACCIDENT_SCENARIOS, HUB_TITLE, cityPath, cityScenarioPath, findCity, findScenario, scenarioLead, scenarioTitle } from '@/features/accident-help/content';
import { seoMeta, type Trail } from '@/features/seo/meta';

export const revalidate = 3600;
// dynamicParams stays on (see ../page.tsx): an unknown address still answers notFound()
type Params = { params: Promise<{ city: string; scenario: string }> };
export const generateStaticParams = () => ACCIDENT_CITIES.flatMap((c) => ACCIDENT_SCENARIOS.map((x) => ({ city: c.slug, scenario: x.slug })));

async function find(params: Params['params']) {
  const p = await params;
  const c = findCity(p.city); const x = findScenario(p.scenario);
  if (!c || !x) notFound();
  return { c, x };
}

export async function generateMetadata({ params }: Params) {
  const { c, x } = await find(params);
  return seoMeta({ title: `${scenarioTitle(x.name, c.name)} | CarmaCars`, path: cityScenarioPath(c.slug, x.slug), description: scenarioLead(x.lead, c.name).slice(0, 300) });
}

export default async function Page({ params }: Params) {
  const { c, x } = await find(params);
  const trail: Trail = [['Home', '/'], [HUB_TITLE, ACCIDENT_HUB], [`Car accident in ${c.name}`, cityPath(c.slug)], [x.name]];
  return <AccidentHelpPage h1={scenarioTitle(x.name, c.name)} lead={scenarioLead(x.lead, c.name)} path={cityScenarioPath(c.slug, x.slug)} trail={trail} extra={x.extra} areaName={c.name} citySlug={c.slug}
    crumbName={`What to do after a car accident in ${c.name}: ${x.name}`} />;
}
