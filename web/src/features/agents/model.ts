// REQ-781 (6150): what the Agents pages read, and the words they show. Pure, so the pages and the unit test share it.
export type AgentStatus = 'queued' | 'running' | 'done' | 'handed_back' | 'failed' | 'cancelled';
export interface AgentAction { at: string; tool: string; target: string | null; ok: boolean; error: string | null; before: unknown; after: unknown }
export interface AgentItem {
  id: string; number: string; role: string; agent?: string; source: 'chat' | 'auto_reply' | 'staff' | 'undo' | 'inbox' | 'todo' | 'routine' | 'whatsapp' | 'etransfer' | 'insurer_call'; title: string; detail: string | null; status: AgentStatus; priority: number;
  attempts: number; outcome: string | null; created_at: string; claimed_at: string | null; finished_at: string | null; asked_by: string | null; task_id: string | null;
  actions: AgentAction[]; action_count: number;
}
export interface AgentRole {
  role: string; label: string; name: string; name_shown: boolean; job: string; enabled: boolean; user_id: string | null; agent: string | null; note: string | null; max_per_hour: number;
  academy: { path: string; sections: number; passed: number }; queued: number; running: number; done_7d: number; handed_back_7d: number; failed_7d: number; last_seen: string | null;
}
/** REQ-1218 (7294): an owner the agents report to and take requests from on WhatsApp. */
export interface AgentContact { id: string; name: string; phone: string; active: boolean; last_sent: string | null }
export interface AgentOverview { admin: boolean; admins: Array<{ id: string; name: string }>; roles: AgentRole[]; items: AgentItem[]; contacts?: AgentContact[] }

/** REQ-1530 (7953): one line of the daily check. */
export const REVIEW_KIND = { promise: 'Promise not kept in time', over_person: 'Wrote over a person', same_link: 'Same link again and again', holding: 'Standard line instead of an answer', not_done: 'Said done, was not', review: 'Found by the second reader' } as const;
export const REVIEW_ROLE: Record<string, string> = { cs: 'Customer service', sales: 'Sales', fleet: 'Fleet', finance: 'Finance', growth: 'Growth', admin: 'General Admin tasks', field: 'Field dispatch' };
export interface ReviewRow { id: string; kind: keyof typeof REVIEW_KIND; role: string; convo: string | null; who: string | null; said: string | null; detail: string; at: string; state: 'open' | 'fixed' | 'noted'; lesson: string | null }
export interface Review { messages: number; read: number; problems: number; open: number; rows: ReviewRow[]
  /** REQ-1556 (8007): averages of 7 days, out of 5 */
  scores: { tone: number | null; useful: number | null; closing: number | null }
  wrote: { days: Array<Wrote & { day: string; asked: number }>; channels: Array<Wrote & { channel: string; n: number }> }
  step_ins: Array<{ why: keyof typeof STEP_IN; n: number; fix: string | null }> }
export interface Wrote { code: number; site_ai: number; agents: number; staff: number; keys: number }
/** Why a person wrote in place of an agent, in the words of the daily reader. */
export const STEP_IN = { no_fact: 'The agent could not see a fact', no_tool: 'The agent has no tool for it', limit: 'A site limit held the agent back', wrong: 'An agent or automatic message was wrong', late: 'Nobody had answered yet', owner: 'Only an owner decides it', not_needed: 'The agent could have done it' } as const;
export const WROTE_CHANNEL: Record<string, string> = { sms: 'Text', email: 'Email', chat: 'Live chat', portal: 'Portal', whatsapp: 'WhatsApp', call: 'Calls', messenger: 'Messenger', instagram: 'Instagram' };

export const AGENT_ROLES = ['cs', 'sales', 'fleet', 'finance', 'growth', 'admin', 'field'] as const;
export const STATUS_LABEL: Record<AgentStatus, string> = { queued: 'Waiting', running: 'Working', done: 'Done', handed_back: 'Needs a person', failed: 'Failed', cancelled: 'Cancelled' };
export const SOURCE_LABEL: Record<AgentItem['source'], string> = { chat: 'Live chat', auto_reply: 'Auto reply', staff: 'Asked by staff', undo: 'Undo', inbox: 'Waiting message', todo: 'Open To do', routine: 'Daily round', whatsapp: 'WhatsApp', etransfer: 'e-Transfer', insurer_call: 'Insurer call' };
/** The Badge key (features/admin/ui.tsx) that gives each status its colour. */
export const STATUS_TONE: Record<AgentStatus, string> = { queued: 'open', running: 'sent', done: 'approved', handed_back: 'needs_review', failed: 'failed', cancelled: 'cancelled' };

/** The academy before switching on (owner, Dec 5): every section of the role's path passed with the agent's own account. */
export const academyDone = (r: AgentRole): boolean => !!r.user_id && r.academy.passed >= r.academy.sections;

/** An agent that has not called the site for 15 minutes while its queue has work is probably off: the office PC is down or logged out. */
export function agentSilent(r: AgentRole, now = Date.now()): boolean {
  if (!r.enabled || r.queued + r.running === 0) return false;
  return !r.last_seen || now - Date.parse(r.last_seen) > 15 * 60_000;
}
/** The tools that change nothing: no undo for a run made only of these. */
export const READ_ONLY_TOOL = /^(list_|get_|whoami$|message_thread$|car_|rep_|staff_onboarding_status|site_|heal_|townhall_status|search_)/;
export function canUndo(it: AgentItem): boolean {
  return it.actions.some((a) => a.ok && !a.tool.endsWith(':preview') && !READ_ONLY_TOOL.test(a.tool));
}

/** REQ-1174: the desk's columns, in the order a person reads them: what needs them first. */
export const DESK_ORDER: AgentStatus[] = ['handed_back', 'failed', 'running', 'queued', 'done', 'cancelled'];
export function deskCounts(items: AgentItem[]): Record<AgentStatus, number> {
  const c: Record<AgentStatus, number> = { queued: 0, running: 0, done: 0, handed_back: 0, failed: 0, cancelled: 0 };
  for (const it of items) c[it.status] += 1;
  return c;
}
/** REQ-1174: the bookings a request is about (CC-10597 style numbers in its words, its answer or the agent's calls), each once. */
export function bookingRefs(it: AgentItem): string[] {
  const text = [it.title, it.detail, it.outcome, ...it.actions.map((a) => a.target)].filter(Boolean).join(' ');
  return [...new Set(text.match(/\bCC-\d{3,7}\b/gi)?.map((x) => x.toUpperCase()) ?? [])].slice(0, 5);
}

/** REQ-1561: one thing our team tells customers. waits: our team said something else than instead_of, an Admin picks. */
export interface KnowledgeRow { id: string; topic: string; ask: string; answer: string; website: boolean; origin: 'owner' | 'staff' | 'admin'; status: 'active' | 'waits' | 'off'; taught_again: number; checked_ok: boolean | null; checked_note: string | null; instead_of: string | null }
export interface Knowledge { rows: KnowledgeRow[]; again: number; checked: number; right: number }
