import { pageMeta } from '@/features/seo/meta';
import { requireAdmin } from '@/server/admin/data';
import { PageHead } from '@/features/admin/ui';
import { agentOverview } from '@/server/agents';
import { AgentsPanel } from '@/features/agents/AgentsPanel';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Agents', path: '/admin/agents', noindex: true, description: 'Role agents that take escalations from the site assistant: setup, queue and what each did.' });

// REQ-780 (5995, REQ-681): the role agents. The site's own model answers first; what it hands to a person can go to the agent of that role,
// which runs on the office PC. Every request, what the agent did and what it handed back.
export default async function AgentsPage() {
  const { user } = await requireAdmin('/admin/agents');
  const data = await agentOverview(user.id);
  return (<>
    <PageHead title="Agents" kicker="Settings"
      purpose="An agent for each staff role takes what the site assistant cannot answer. It works through the Admin connector, previews before it changes anything, and hands money and anything unclear back to a person as a To do. Anyone on staff can also ask an agent to do an Admin task." />
    <AgentsPanel data={data} />
  </>);
}
