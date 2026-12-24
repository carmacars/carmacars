import { pageMeta } from '@/features/seo/meta';
import { SEND_TO_SIGN, SendToSignList } from '@/features/pdf-sign/views';
import { PageHead } from '@/features/admin/ui';
import { page } from '@/server/admin/api';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Send to sign', path: '/admin/send-to-sign', noindex: true, description: 'Upload any PDF, place the fields and send it to be signed.' });

// REQ-1339: any PDF, sent for signature by link; every document sent from any portal.
export default async function SendToSign() {
  await page('/admin/send-to-sign');
  return (<>
    <PageHead title={SEND_TO_SIGN} kicker="Documents" purpose="Any PDF. The site finds where to sign; each signer gets a link." />
    <SendToSignList portal="admin" />
  </>);
}
