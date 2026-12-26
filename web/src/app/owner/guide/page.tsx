import { pageMeta } from '@/features/seo/meta';
import { requireOwner } from '@/server/owner/data';
import { guideFor } from '@/server/guides';
import { GuideView } from '@/features/guides/GuideView';
import { GUIDE } from '@/features/app-words/owner-account';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: GUIDE.title, path: '/owner/guide', noindex: true, description: GUIDE.description });

export default async function OwnerGuide() {
  const { user, home } = await requireOwner('/owner/guide');
  const g = await guideFor(user, 'owner');
  // the owner guide holds the partner chapter; a partner reads it under their own name (REQ-1307)
  return <GuideView g={home.kind === 'partner' ? { ...g, title: GUIDE.partnerTitle } : g} portal="owner" pdfHref="/guide-pdf/owner" />;
}
