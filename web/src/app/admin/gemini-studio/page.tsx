import { pageMeta } from '@/features/seo/meta';
import { requireAdmin } from '@/server/admin/data';
import { PageHead } from '@/features/admin/ui';
import { studioList, studioMarketingList } from '@/server/gemini-studio';
import { byCar } from '@/features/gemini-studio/studio';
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
      purpose="Each car view waiting for an image, in the standard order. Copy the images and the words into the Gemini app, then paste the image it makes once you have checked it: the right angle, the car's own colour and wheels, and no licence plate. The site puts every outside view on the same dealership backdrop and publishes it in its place. Below them: the Marketplace and social copies that need a new place or a person." />
    <GeminiStudio cars={cars} copies={copies} />
  </>);
}
