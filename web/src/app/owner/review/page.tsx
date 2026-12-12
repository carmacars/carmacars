import { pageMeta } from '@/features/seo/meta';
import { rpc } from '@/lib/db/repo';
import { Back } from '@/features/portal/Blocks';
import { requireOwner } from '@/server/owner/data';
import { OwnerReview, type ReviewData } from '@/features/owner-billing/OwnerReview';
import { REVIEW } from '@/features/app-words/owner-account';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: REVIEW.title, path: '/owner/review', noindex: true, description: REVIEW.description });

// What CarmaCars entered for the owner, to check and correct before signing (migration 0067).
export default async function OwnerReviewPage() {
  const { user, home } = await requireOwner('/owner/review');
  const data = (await rpc('server_owner_review', { p_by: user.id }, { role: 'service_role' })) as unknown as ReviewData;
  return (
    <>
      <Back href="/owner">{REVIEW.back}</Back>
      <header className="stack"><p className="pt-kicker">{REVIEW.kicker}</p><h1 className="d2">{REVIEW.title}</h1>
        <p className="muted">{REVIEW.lead}</p></header>
      <OwnerReview data={data} trackers={home.trackers_available} />
    </>
  );
}
