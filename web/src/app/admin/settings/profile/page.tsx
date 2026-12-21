import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { Act } from '@/features/admin/Act';
import { Card, Kv, PageHead } from '@/features/admin/ui';
import { StaffDigestChoice } from '@/features/notifications/StaffDigestChoice';
import { NotifyPanel } from '@/features/notifications/NotifyPanel';
import { SignInSettings } from '@/features/portal/SignInSettings';
import { signInState } from '@/server/sign-in-settings';
import { selfProfile } from '@/server/self-profile';
import { SelfProfile } from '@/features/portal/SelfProfile';
import { ShiftFeedCard } from '@/features/shift-feed/ShiftFeedCard';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'My profile', path: '/admin/settings/profile', noindex: true, description: 'How To do and the assistant greet you.' });

// Settings > My profile (migration 0324): the greeting name of the signed-in Admin. To do and the staff assistant greet
// it whole ("Sam and Alex" for a login the owners share); empty, the first name of the account.
export default async function MyProfile() {
  const { read, user } = await page('/admin/settings/profile');
  const p = await read<{ email: string; name: string | null; greeting_name: string | null; greeting: string | null }>('my_profile');
  const [si, sp] = await Promise.all([signInState(user.id), selfProfile(user.id)]);
  return (
    <>
      <PageHead title="My profile" kicker={<Link prefetch={false} className="link" href="/admin/settings">Settings</Link>} purpose="How To do and the assistant greet you on this login." />
      <Card title="Greeting" testId="my-profile">
        <Kv rows={[['Account', p.email], ['Account name', p.name ?? 'Not set'], ['Greeting name', p.greeting_name ?? 'Not set: the account name is used']]} />
        <Act action="my_greeting_save" label="Change the greeting name" variant="primary" title="Greeting name" submitLabel="Save" testId="my-greeting" refresh={['/admin', '/admin/settings/profile']}
          done="Saved. To do greets this name now."
          fields={[{ name: 'greeting_name', label: 'Greeting name', value: p.greeting_name ?? '', placeholder: 'For example: Sam and Alex',
            hint: 'Shown whole on To do ("Good morning, Sam and Alex") and in the assistant. Empty: the first name of the account.' }]} />
      </Card>
      {sp && <SelfProfile data={sp} />}
      {si && <SignInSettings state={si} />}
      {/* REQ-322: the Admin's own calendar: shifts, townhalls, interviews and Admin calls */}
      <ShiftFeedCard userId={user.id} call="admin_read" primary />
      <StaffDigestChoice userId={user.id} refresh={['/admin/settings/profile']} />
      {/* r48 (3260): each kind of notification by channel, quiet hours, instant or a summary */}
      <NotifyPanel userId={user.id} portal="admin" idp="np-admin" />
    </>
  );
}
