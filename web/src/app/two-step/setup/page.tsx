import { redirect } from 'next/navigation';
import { pageMeta } from '@/features/seo/meta';
import { auth } from '@/lib/auth';
import { TwoStepSetup } from '@/features/forms/TwoStep';
import { AUTH } from '@/features/forms/auth-words';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Set up two-step sign-in', path: '/two-step/setup', noindex: true, description: 'Add an authenticator app.' });
const safe = (n?: string) => (n && /^\/(?!\/)[\w\-/?=&.]*$/.test(n) ? n : null);

// Enrolment (Supabase Auth TOTP factor). Staff must do this before the staff two-step switch is turned on;
// with the switch on, a staff member without it is sent here after the password.
export default async function Setup({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const a = await auth();
  if (!(await a.currentUser())) redirect(`/sign-in?next=${encodeURIComponent(`/two-step/setup${next ? `?next=${next}` : ''}`)}`);
  const has = (await a.mfaFactors().catch(() => [])).some((f) => f.verified);
  return (
    <div className="wrap stack" style={{ maxWidth: '28rem', paddingBlock: 'var(--s-7)' }}>
      <h1 className="d2">{AUTH.setupTitle}</h1>
      <p className="muted">{has ? AUTH.setupOn : AUTH.setupOff}</p>
      <TwoStepSetup next={safe(next)} />
    </div>
  );
}
