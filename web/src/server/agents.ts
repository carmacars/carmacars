import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { AgentOverview } from '@/features/agents/model';

// REQ-781 (6150): the role agents' reads and writes. Every call names the person; the database checks it again.
const SR = { role: 'service_role' as const };

export async function agentOverview(userId: string): Promise<AgentOverview> {
  return (await rpc('server_agent_overview', { p_user: userId }, SR)) as unknown as AgentOverview;
}
export async function agentAsk(userId: string, role: string, title: string, detail: string | null): Promise<{ id: string; number: string }> {
  return (await rpc('server_agent_ask', { p_user: userId, p_role: role, p_title: title, p_detail: detail ?? undefined }, SR)) as unknown as { id: string; number: string };
}
export async function agentCancel(userId: string, id: string, retry: boolean): Promise<void> {
  await rpc('server_agent_cancel', { p_user: userId, p_id: id, p_retry: retry }, SR);
}
export async function agentUndo(adminId: string, id: string): Promise<{ number: string }> {
  return (await rpc('server_agent_undo', { p_admin: adminId, p_id: id }, SR)) as unknown as { number: string };
}
export async function agentSetRole(adminId: string, role: string, user: string | null, enabled: boolean, note: string | null, max: number): Promise<void> {
  await rpc('server_agent_set_role', { p_admin: adminId, p_role: role, p_user: user as never, p_enabled: enabled, p_note: note ?? undefined, p_max: max }, SR);
}
/** The office PC's steps (next, finish, alive) behind the agent's own API key. */
export async function agentOp(hash: string, op: string, args: Record<string, unknown>, client: string): Promise<{ ok: boolean; status?: number; error?: string } & Record<string, unknown>> {
  return (await rpc('server_agent_op', { p_hash: hash, p_op: op, p_args: args as never, p_client: client }, SR)) as unknown as { ok: boolean; status?: number; error?: string } & Record<string, unknown>;
}
