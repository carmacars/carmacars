import Link from '@/components/Link';
import { Suspense } from 'react';
import { AuthShell, AuthTabs } from '@/features/forms/AuthShell';
import { ProviderButtons } from '@/features/forms/ProviderButtons';
import { SignInForm } from '@/features/forms/AuthForms';
import { AUTH } from '@/features/forms/auth-words';
import { TabletSignIn } from '@/features/kiosk/TabletSignIn';
import { LockedNotice } from '@/features/access/LockedNotice';
import { seoMeta } from '@/features/seo/meta';
import { fill, getTokensLite } from '@/lib/site';

export async function generateMetadata() {
  // the brand only: the full tokens read the whole fleet (200 to 300 ms), which this page never shows
  const t = await getTokensLite();
  return seoMeta({ title: fill('Sign in | {{brand}}', t), path: '/sign-in', noindex: true, description: fill('Sign in to {{brand}} to see your bookings, agreements, statements and, for owners, your cars and payouts.', t) });
}
export default function SignIn() {
  return (
    <div className="p-auth">
      <AuthShell side={AUTH.promise} sideText="Renters see bookings, agreements and statements. Owners see their cars, calendar and payouts.">
        <h1 className="d2">{AUTH.signIn}</h1>
        <Suspense fallback={null}><LockedNotice /></Suspense>
        <Suspense fallback={null}><TabletSignIn /></Suspense>
        <AuthTabs current="in" />
        <Suspense fallback={<div className="auth__hold" aria-hidden="true" />}><ProviderButtons intent="signin" /></Suspense>
        <Suspense fallback={<div className="auth__hold auth__hold--in" aria-hidden="true" />}><SignInForm /></Suspense>
        <p className="small muted">{AUTH.noAccount} <Link className="link" href="/cars">{AUTH.noAccountLink}</Link>.</p>
      </AuthShell>
    </div>
  );
}
