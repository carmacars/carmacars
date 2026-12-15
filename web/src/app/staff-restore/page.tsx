import { AuthShell } from '@/features/forms/AuthShell';
import { seoMeta } from '@/features/seo/meta';
import { RestoreButton } from './RestoreButton';
import { AccessReasonNote } from '@/features/access/Access';
import { staffAccessReason } from '@/server/after-sign-in';

// r48 CM (3113): the link of the suspension email. One button asks the Admins for access back; Unlock on Staff approves it.
export const dynamic = 'force-dynamic';
export function generateMetadata() {
  return seoMeta({ title: 'Restore your staff access | CarmaCars', path: '/staff-restore', noindex: true, description: 'Ask for your CarmaCars staff access back.' });
}
export default async function StaffRestore({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const { t } = await searchParams;
  const token = typeof t === 'string' ? t.slice(0, 64) : '';
  // REQ-556: the reason of this suspension (inactivity or townhalls), read by the link's token
  const why = /^[0-9a-f-]{36}$/i.test(token) ? await staffAccessReason({ token }) : null;
  return (
    <div className="p-auth">
      <AuthShell side="CarmaCars staff" sideText="Staff access is suspended after days in a row without using the portal, or after missed weekly townhalls.">
        <h1 className="d2">You no longer have access</h1>
        <AccessReasonNote r={why} />
        <p>Ask for your access back: an Admin approves it, then you can sign in again.</p>
        <RestoreButton token={token} />
      </AuthShell>
    </div>
  );
}
