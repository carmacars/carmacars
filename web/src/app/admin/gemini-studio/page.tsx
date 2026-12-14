import { pageMeta } from '@/features/seo/meta';
import { requireAdmin } from '@/server/admin/data';
import { PageHead } from '@/features/admin/ui';
import { studioList, studioMarketingList } from '@/server/gemini-studio';
import { STUDIO_RULES, byCar } from '@/features/gemini-studio/studio';
import { GeminiStudio } from '@/features/gemini-studio/GeminiStudio';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Gemini studio', path: '/admin/gemini-studio', noindex: true, description: 'Car views made in the Gemini app, in the standard order and on the dealership backdrop.' });

// REQ-743 (5740, 5741): every car view and every Marketplace and social copy waiting for an image, with its images and words for the Gemini app and a place to paste the result.
export default async function GeminiStudioPage() {
  const { user } = await requireAdmin('/admin/gemini-studio');
  const [views, copies] = await Promise.all([studioList(user.id, 80), studioMarketingList(user.id, 80)]);
  const cars = byCar(views);
  return (<>
    <PageHead title="Gemini studio" kicker="Listings"
      purpose="Car views waiting for an image, then copies that need a person." />
    <GeminiStudio cars={cars} copies={copies} rules={STUDIO_RULES} />
  </>);
}
