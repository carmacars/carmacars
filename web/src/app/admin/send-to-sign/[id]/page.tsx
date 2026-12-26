import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { SEND_TO_SIGN, SendToSignOne, signDoc } from '@/features/pdf-sign/views';
import { PageHead } from '@/features/admin/ui';
import { page } from '@/server/admin/api';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'A document to sign', path: '/admin/send-to-sign', noindex: true, description: 'Upload any PDF, place the fields and send it to be signed.' });

export default async function SendToSignDocument({ params }: { params: Promise<{ id: string }> }) {
  await page('/admin/send-to-sign');
  const d = await signDoc('admin', (await params).id);
  return (<>
    <PageHead title={d.title} kicker={<Link prefetch={false} className="link" href="/admin/send-to-sign">{SEND_TO_SIGN}</Link>} />
    <SendToSignOne portal="admin" d={d} />
  </>);
}
