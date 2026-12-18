import { pageMeta } from '@/features/seo/meta';
import { vaPage } from '@/server/va';
import { PageHead } from '@/features/admin/ui';
import { VoiceSelfCheck } from '@/features/phone/VoiceSelfCheck';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Check my phone', path: '/staff/call-check', noindex: true, description: 'Tests the microphone, the call token and a test call from this browser.' });

// REQ-1172: the same test call the Admin has in Settings > Calls, for every staff member (Sales first). A failed step is
// kept in the error log, so a report needs no questions.
export default async function CallCheck() {
  await vaPage('/staff/call-check');
  return (<><PageHead title="Check my phone" purpose="Tests the call path from this browser." /><VoiceSelfCheck staff /></>);
}
