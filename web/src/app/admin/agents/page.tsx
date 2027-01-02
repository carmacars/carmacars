import { pageMeta } from '@/features/seo/meta';
import { requireAdmin } from '@/server/admin/data';
import { tabOf } from '@/features/admin/hubs';
import { PageHead, Tabs } from '@/features/admin/ui';
import { agentActivity, agentKnowledge, agentOverview, agentReview } from '@/server/agents';
import { AgentActivity } from '@/features/agents/AgentActivity';
import { AgentKnowledge } from '@/features/agents/AgentKnowledge';
import { AgentReview } from '@/features/agents/AgentReview';
import { AgentsPanel } from '@/features/agents/AgentsPanel';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Agent desk', path: '/admin/agents', noindex: true, description: 'Role agents that take escalations from the site assistant: setup, queue and what each did.' });
const BASE = '/admin/agents';
const ACTIVITY = `${BASE}?tab=activity`;
const REVIEW = `${BASE}?tab=review`;
const KNOWLEDGE = `${BASE}?tab=knowledge`;
const one = (v: string | undefined, re: RegExp) => (v && re.test(v) ? v : undefined);

// REQ-781 (6150, REQ-681): the role agents. The site's own model answers first; what it hands to a person can go to the agent of that role,
// which runs on the office PC. Desk: every request in its state, and the setup. Activity (REQ-1341): every action, hand-over and failure, with undo.
export default async function AgentsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ user }, q] = await Promise.all([requireAdmin(BASE), searchParams]);
  const tab = tabOf(['desk', 'activity', 'review', 'knowledge'] as const, q.tab);
  const sp = { agent: one(q.agent, /^[a-z_]{2,20}$/), kind: one(q.kind, /^(did|person|failed)$/), before: one(q.before, /^\d{4}-\d{2}-\d{2}T[\d:.+-]{8,30}Z?\|[a-z0-9-]{2,60}$/) };
  return (<>
    <PageHead title="Agent desk" kicker="Site health" purpose={tab === 'desk' ? 'Tell an agent what to do. Money and unclear cases come back as a To do.' : undefined} />
    <Tabs label="Agent desk" current={tab === 'desk' ? BASE : tab === 'review' ? REVIEW : tab === 'knowledge' ? KNOWLEDGE : ACTIVITY} items={[[BASE, 'Desk'], [ACTIVITY, 'Activity'], [REVIEW, 'Review'], [KNOWLEDGE, 'Knowledge']]} />
    {tab === 'desk' ? <AgentsPanel data={await agentOverview(user.id)} /> : tab === 'knowledge' ? <AgentKnowledge data={await agentKnowledge(user.id)} /> : tab === 'review' ? <AgentReview data={await agentReview(user.id)} /> : <AgentActivity data={await agentActivity(user.id, { role: sp.agent, kind: sp.kind, before: sp.before })} base={ACTIVITY} sp={sp} />}
  </>);
}
