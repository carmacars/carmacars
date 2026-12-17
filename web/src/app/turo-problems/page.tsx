import { TuroPageView } from '@/features/turo-pages/TuroPage';
import { TURO_HUB, TURO_HUB_TITLE } from '@/features/turo-pages/content';
import { seoMeta, type Trail } from '@/features/seo/meta';

export const revalidate = 3600;
const trail: Trail = [['Home', '/'], [TURO_HUB_TITLE]];

export async function generateMetadata() {
  return seoMeta({ title: `${TURO_HUB_TITLE} | CarmaCars`, path: TURO_HUB, description: 'Had a problem with a Turo trip? What Turo’s own help pages say, with links to the source, what to keep and who to ask. We are a car rental company in Toronto.' });
}

export default function Page() {
  return <TuroPageView page={null} path={TURO_HUB} trail={trail} />;
}
