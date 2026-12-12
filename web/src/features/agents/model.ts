// REQ-781 (6150): what the Agents pages read, and the words they show. Pure, so the pages and the unit test share it.
export type AgentStatus = 'queued' | 'running' | 'done' | 'handed_back' | 'failed' | 'cancelled';
export interface AgentAction { at: string; tool: string; target: string | null; ok: boolean; error: string | null; before: unknown; after: unknown }
export interface AgentItem {
  id: string; number: string; role: string; source: 'chat' | 'auto_reply' | 'staff' | 'undo'; title: string; detail: string | null; status: AgentStatus; priority: number;
  attempts: number; outcome: string | null; created_at: string; claimed_at: string | null; finished_at: string | null; asked_by: string | null; task_id: string | null;
  actions: AgentAction[]; action_count: number;
}
export interface AgentRole {
  role: string; label: string; enabled: boolean; user_id: string | null; agent: string | null; note: string | null; max_per_hour: number;
  academy: { path: string; sections: number; passed: number }; queued: number; running: number; done_7d: number; handed_back_7d: number; failed_7d: number; last_seen: string | null;
}
export interface AgentOverview { admin: boolean; admins: Array<{ id: string; name: string }>; roles: AgentRole[]; items: AgentItem[] }

export const AGENT_ROLES = ['cs', 'sales', 'fleet', 'finance', 'growth', 'admin'] as const;
export const STATUS_LABEL: Record<AgentStatus, string> = { queued: 'Waiting', running: 'Working', done: 'Done', handed_back: 'Needs a person', failed: 'Failed', cancelled: 'Cancelled' };
export const SOURCE_LABEL: Record<AgentItem['source'], string> = { chat: 'Live chat', auto_reply: 'Auto reply', staff: 'Asked by staff', undo: 'Undo' };
/** The Badge key (features/admin/ui.tsx) that gives each status its colour. */
export const STATUS_TONE: Record<AgentStatus, string> = { queued: 'open', running: 'sent', done: 'approved', handed_back: 'needs_review', failed: 'failed', cancelled: 'cancelled' };

/** The academy before switching on (Abbas, Dec 5): every section of the role's path passed with the agent's own account. */
export const academyDone = (r: AgentRole): boolean => !!r.user_id && r.academy.passed >= r.academy.sections;

/** An agent that has not called the site for 15 minutes while its queue has work is probably off: the office PC is down or logged out. */
export function agentSilent(r: AgentRole, now = Date.now()): boolean {
  if (!r.enabled || r.queued + r.running === 0) return false;
  return !r.last_seen || now - Date.parse(r.last_seen) > 15 * 60_000;
}
/** The tools that change nothing: no undo for a run made only of these. */
export const READ_ONLY_TOOL = /^(list_|get_|whoami$|car_|rep_|staff_onboarding_status|site_|heal_|townhall_status|search_)/;
export function canUndo(it: AgentItem): boolean {
  return it.actions.some((a) => a.ok && !a.tool.endsWith(':preview') && !READ_ONLY_TOOL.test(a.tool));
}
