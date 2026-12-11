import Link from '@/components/Link';
import { AuthShell } from '@/features/forms/AuthShell';
import { ResendConfirmForm, ResetForm } from '@/features/forms/AuthForms';
import { AUTH } from '@/features/forms/auth-words';
import { pageMeta } from '@/features/seo/meta';
import { lastEmail } from '@/server/auth-links';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'This link has expired', path: '/link-expired', noindex: true, description: 'Get a new link by email.' });

// Where an email link that has expired (24 hours) or was already used lands (src/app/auth/callback/route.ts).
// One button sends a new one; the address asked with on this device is filled in.
export default async function LinkExpired({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const { kind } = await searchParams;
  const email = (await lastEmail()) ?? undefined;
  const confirm = kind === 'confirm';
  return (
    <div className="p-auth">
      <AuthShell side="Links work once, for 24 hours." sideText="That keeps your account safe if an old email is opened by someone else. A new link takes a minute.">
        <h1 className="d2">{AUTH.expiredTitle}</h1>
        <p className="muted" data-testid="link-expired">{confirm ? AUTH.expiredConfirm : kind === 'invite' ? AUTH.expiredInvite : AUTH.expiredPassword}</p>
        {confirm ? <ResendConfirmForm email={email} /> : <ResetForm email={email} label={AUTH.sendNewLink} idPrefix="le" />}
        <p className="small"><Link className="link" href="/sign-in">{AUTH.backToSignIn}</Link></p>
      </AuthShell>
    </div>
  );
}
