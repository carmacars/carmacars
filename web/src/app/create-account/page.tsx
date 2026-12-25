import { GuideMe } from '@/features/guide-me/GuideMe';
import Link from '@/components/Link';
import { Suspense } from 'react';
import { AuthShell, AuthTabs } from '@/features/forms/AuthShell';
import { ProviderButtons } from '@/features/forms/ProviderButtons';
import { SignUpForm } from '@/features/forms/AuthForms';
import { AUTH } from '@/features/forms/auth-words';
import { seoMeta } from '@/features/seo/meta';
import { fill, getTokens } from '@/lib/site';

export async function generateMetadata() {
  const t = await getTokens();
  return seoMeta({ title: fill('Create an account | {{brand}}', t), path: '/create-account', noindex: true, description: fill('Create a {{brand}} account to follow your requests, sign agreements and see statements.', t) });
}
export default async function CreateAccount() {
  const t = await getTokens();
  return (
    <div className="p-auth">
      <AuthShell side="One sign‑in for renters, owners and staff." sideText="Renters see bookings, agreements and statements. Owners see their cars, calendar and payouts.">
        <h1 className="d2">{AUTH.createAccount}</h1>
        <div className="gm-public"><GuideMe portal="public" /></div>
        <AuthTabs current="new" />
        <Suspense fallback={<div className="auth__hold" aria-hidden="true" />}><ProviderButtons intent="signup" /></Suspense>
        <Suspense fallback={<div className="auth__hold auth__hold--new" aria-hidden="true" />}><SignUpForm minAge={t.minAge!} /></Suspense>
        <p className="small muted">{AUTH.noAccount} <Link className="link" href="/cars">{AUTH.noAccountLink}</Link>.</p>
      </AuthShell>
    </div>
  );
}
