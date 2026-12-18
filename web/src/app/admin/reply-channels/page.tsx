import { pageMeta } from '@/features/seo/meta';
import { requireAdmin } from '@/server/admin/data';
import { PageHead } from '@/features/admin/ui';
import { replyMatrix } from '@/server/reply-channels';
import { ReplyChannels } from '@/features/reply-channels/ReplyChannels';
import '@/features/agents/agents.css';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Reply channels', path: '/admin/reply-channels', noindex: true, description: 'Every automatic reply channel: connected, last reply, who answered, who is waiting.' });

// REQ-1173 (7219): text, email, live chat, WhatsApp, Messenger and Instagram on one page, with the daily live check.
export default async function ReplyChannelsPage() {
  await requireAdmin('/admin/reply-channels');
  return (<><PageHead title="Reply channels" kicker="Site health" purpose="Every message gets a reply from code, then the assistant, then a person." /><ReplyChannels rows={await replyMatrix()} /></>);
}
