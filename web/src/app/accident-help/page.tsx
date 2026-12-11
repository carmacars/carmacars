import { AccidentHelpPage } from '@/features/accident-help/AccidentHelpPage';
import { ACCIDENT_HUB, CALL_SUB, HUB_TITLE } from '@/features/accident-help/content';
import { seoMeta, type Trail } from '@/features/seo/meta';

export const revalidate = 3600;
const trail: Trail = [['Home', '/'], [HUB_TITLE]];

export async function generateMetadata() {
  return seoMeta({ title: `${HUB_TITLE} | CarmaCars`, path: ACCIDENT_HUB,
    description: 'Hurt or in danger? Call 911. Then the Ontario steps: police report, photos, your insurer, and who to call first for the claim, towing, repairs and a replacement car.' });
}

export default function Page() {
  return <AccidentHelpPage h1={HUB_TITLE} lead={`Call 911 if anyone is hurt. Then call CarmaCars before anyone else about the car. ${CALL_SUB}`} path={ACCIDENT_HUB} trail={trail} />;
}
