import { pageMeta } from '@/features/seo/meta';
import { vaPage } from '@/server/va';
import { PageHead } from '@/features/admin/ui';
import { agentOverview } from '@/server/agents';
import { AgentsPanel } from '@/features/agents/AgentsPanel';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Ask an agent', path: '/staff/agents', noindex: true, description: 'Ask a role agent to do a task, and see its answer.' });

// REQ-781 (5995): staff ask an agent to do a task and read its answer. They see only their own requests.
export default async function StaffAgents() {
  const { user } = await vaPage('/staff/agents', ['cs', 'fleet', 'finance', 'sales']);
  const data = await agentOverview(user.id);
  return (<><PageHead title="Ask an agent" purpose="Send a task to the agent of a role. It answers here and in your notices. It never sends money: anything that needs a person comes back to you as a To do." /><AgentsPanel data={data} /></>);
}
