import { pageMeta } from '@/features/seo/meta';
import { SEND_TO_SIGN, SendToSignList } from '@/features/pdf-sign/views';
import { ChromePageHeader } from '@/features/portal/Chrome';
import { requireOwner } from '@/server/owner/data';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Send to sign', path: '/owner/send-to-sign', noindex: true, description: 'Upload any PDF, place the fields and send it to be signed.' });

// REQ-1339: any PDF, sent for signature by link, and what this person sent.
export default async function SendToSign() {
  await requireOwner('/owner/send-to-sign');
  return (<>
    <ChromePageHeader title={SEND_TO_SIGN} purpose="Any PDF. The site finds where to sign; each signer gets a link." />
    <SendToSignList portal="owner" />
  </>);
}
