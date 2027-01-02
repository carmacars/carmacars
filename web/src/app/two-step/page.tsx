import Link from '@/components/Link';
import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { pageMeta } from '@/features/seo/meta';
import { auth } from '@/lib/auth';
import { TwoStepCode } from '@/features/forms/TwoStep';
import { AUTH } from '@/features/forms/auth-words';
import { TabletSignIn } from '@/features/kiosk/TabletSignIn';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Two-step sign-in', path: '/two-step', noindex: true, description: 'The second step of signing in.' });
const safe = (n?: string) => (n && /^\/(?!\/)[\w\-/?=&.]*$/.test(n) ? n : null);

// The second step (Supabase Auth TOTP challenge): the session becomes aal2.
export default async function TwoStep({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const a = await auth();
  if (!(await a.currentUser())) redirect(`/sign-in?next=${encodeURIComponent(safe(next) ?? '/')}`);
  // a read that failed is not "none set up": the code form stays, and checking the code asks again
  const verified = await a.mfaFactors().then((l) => l.filter((f) => f.verified), () => null);
  if (verified && !verified.length) redirect(`/two-step/setup?next=${encodeURIComponent(safe(next) ?? '')}`);
  return (
    <div className="wrap stack" style={{ maxWidth: '28rem', paddingBlock: 'var(--s-7)' }}>
      <h1 className="d2">{AUTH.twoStepTitle}</h1>
      <Suspense fallback={null}><TabletSignIn /></Suspense>
      <p className="muted">{AUTH.twoStepLead}</p>
      <TwoStepCode next={safe(next)} />
      <p className="small"><Link className="link" href="/two-step/setup">{AUTH.twoStepLost}</Link></p>
    </div>
  );
}
