import { pageMeta } from '@/features/seo/meta';
import { requireOwner } from '@/server/owner/data';
import { guideFor } from '@/server/guides';
import { GuideView } from '@/features/guides/GuideView';
import { GUIDE } from '@/features/app-words/owner-account';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: GUIDE.title, path: '/owner/guide', noindex: true, description: GUIDE.description });

export default async function OwnerGuide() {
  const { user } = await requireOwner('/owner/guide');
  return <GuideView g={await guideFor(user, 'owner')} portal="owner" pdfHref="/guide-pdf/owner" />;
}
