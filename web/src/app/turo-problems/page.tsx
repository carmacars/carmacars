import { TuroPageView } from '@/features/turo-pages/TuroPage';
import { HUB_LEAD, TURO_HUB, TURO_HUB_TITLE } from '@/features/turo-pages/content';
import { seoMeta, type Trail } from '@/features/seo/meta';

export const revalidate = 3600;
const trail: Trail = [['Home', '/'], [TURO_HUB_TITLE]];

export async function generateMetadata() {
  return seoMeta({ title: `${TURO_HUB_TITLE} | CarmaCars`, path: TURO_HUB, description: HUB_LEAD.replace('{{brand}}', 'CarmaCars').slice(0, 200) });
}

export default function Page() {
  return <TuroPageView page={null} path={TURO_HUB} trail={trail} />;
}
