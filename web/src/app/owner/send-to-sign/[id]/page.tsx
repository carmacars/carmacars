import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { SEND_TO_SIGN, SendToSignOne, signDoc } from '@/features/pdf-sign/views';
import { ChromePageHeader } from '@/features/portal/Chrome';
import { requireOwner } from '@/server/owner/data';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'A document to sign', path: '/owner/send-to-sign', noindex: true, description: 'Upload any PDF, place the fields and send it to be signed.' });

export default async function SendToSignDocument({ params }: { params: Promise<{ id: string }> }) {
  await requireOwner('/owner/send-to-sign');
  const d = await signDoc('owner', (await params).id);
  return (<>
    <ChromePageHeader title={d.title} kicker={<Link prefetch={false} className="link" href="/owner/send-to-sign">{SEND_TO_SIGN}</Link>} />
    <SendToSignOne portal="owner" d={d} />
  </>);
}
