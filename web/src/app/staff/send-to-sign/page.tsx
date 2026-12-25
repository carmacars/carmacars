import { pageMeta } from '@/features/seo/meta';
import { SEND_TO_SIGN, SendToSignList } from '@/features/pdf-sign/views';
import { redirect } from 'next/navigation';
import { PageHead } from '@/features/admin/ui';
import { requireStaff, rolesOf } from '@/server/door';
import { currentUser } from '@/server/portal/data';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Send to sign', path: '/staff/send-to-sign', noindex: true, description: 'Upload any PDF, place the fields and send it to be signed.' });

// REQ-1339: any PDF, sent for signature by link, and what this person sent.
export default async function SendToSign() {
  const me = await currentUser();
  if (!me) redirect('/sign-in?next=/staff/send-to-sign');
  await requireStaff((await rolesOf(me.id)).va ? 'va' : 'field', '/staff/send-to-sign');
  return (<>
    <PageHead title={SEND_TO_SIGN} purpose="Any PDF. The site finds where to sign; each signer gets a link." />
    <SendToSignList portal="staff" />
  </>);
}
