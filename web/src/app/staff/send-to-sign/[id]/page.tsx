import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { SEND_TO_SIGN, SendToSignOne, signDoc } from '@/features/pdf-sign/views';
import { redirect } from 'next/navigation';
import { PageHead } from '@/features/admin/ui';
import { requireStaff, rolesOf } from '@/server/door';
import { currentUser } from '@/server/portal/data';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'A document to sign', path: '/staff/send-to-sign', noindex: true, description: 'Upload any PDF, place the fields and send it to be signed.' });

export default async function SendToSignDocument({ params }: { params: Promise<{ id: string }> }) {
  const me = await currentUser();
  if (!me) redirect('/sign-in?next=/staff/send-to-sign');
  await requireStaff((await rolesOf(me.id)).va ? 'va' : 'field', '/staff/send-to-sign');
  const d = await signDoc('staff', (await params).id);
  return (<>
    <PageHead title={d.title} kicker={<Link prefetch={false} className="link" href="/staff/send-to-sign">{SEND_TO_SIGN}</Link>} />
    <SendToSignOne portal="staff" d={d} />
  </>);
}
