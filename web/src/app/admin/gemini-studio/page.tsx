import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { requireAdmin } from '@/server/admin/data';
import { PageHead } from '@/features/admin/ui';
import { studioList, studioMarketingList } from '@/server/gemini-studio';
import { STUDIO_RULES, byCar } from '@/features/gemini-studio/studio';
import { GeminiStudio } from '@/features/gemini-studio/GeminiStudio';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Gemini studio', path: '/admin/gemini-studio', noindex: true, description: 'Car views made in the Gemini app, in the standard order and on the dealership backdrop.' });

// REQ-743 (5740, 5741): every car view and every Marketplace and social copy waiting for an image, with its images and words for the Gemini app and a place to paste the result.
export default async function GeminiStudioPage({ searchParams }: { searchParams: Promise<{ vehicle?: string; from?: string }> }) {
  const { user } = await requireAdmin('/admin/gemini-studio');
  const q = await searchParams;
  const vehicle = /^[0-9a-f-]{36}$/.test(q.vehicle ?? '') ? q.vehicle : undefined;
  const from = Math.max(0, Math.floor(Number(q.from) || 0));
  const [{ views, total }, copies] = await Promise.all([studioList(user.id, 80, { vehicle, offset: from }), studioMarketingList(user.id, 80)]);
  const cars = byCar(views);
  return (<>
    <PageHead title="Gemini studio" kicker="Listings"
      purpose="Car views waiting for an image, then copies that need a person." />
    <GeminiStudio cars={cars} copies={vehicle ? copies.filter((c) => c.vehicleId === vehicle) : copies} rules={STUDIO_RULES} />
    <p className="row">
      {vehicle && <Link prefetch={false} className="btn btn--ghost btn--sm" href="/admin/gemini-studio">Show every car</Link>}
      {from > 0 && <Link prefetch={false} className="btn btn--ghost btn--sm" href={`/admin/gemini-studio?${vehicle ? `vehicle=${vehicle}&` : ''}from=${Math.max(0, from - 80)}`}>Earlier views</Link>}
      {from + views.length < total && <Link prefetch={false} className="btn btn--ghost btn--sm" data-testid="studio-more" href={`/admin/gemini-studio?${vehicle ? `vehicle=${vehicle}&` : ''}from=${from + 80}`}>More views ({total - from - views.length})</Link>}
    </p>
  </>);
}
