import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import type { AgentOverview, Knowledge, Review } from '@/features/agents/model';
import { activityWords, type Activity, type Changes } from '@/features/agents/activity';
import { TOOLS } from '@/features/api-access/tools';
import { newSecret, secretPrefix, sha256Hex } from '@/features/api-access/tools';

// REQ-781 (6150): the role agents' reads and writes. Every call names the person; the database checks it again.
const SR = { role: 'service_role' as const };

export async function agentOverview(userId: string): Promise<AgentOverview> {
  return (await rpc('server_agent_overview', { p_user: userId }, SR)) as unknown as AgentOverview;
}
export async function agentAsk(userId: string, role: string, title: string, detail: string | null): Promise<{ id: string; number: string }> {
  return (await rpc('server_agent_ask', { p_user: userId, p_role: role, p_title: title, p_detail: detail ?? undefined }, SR)) as unknown as { id: string; number: string };
}
/** REQ-1174 (7220): one box. The agent of the role the words name (or the chosen role) gets the request. */
export async function agentTell(userId: string, text: string, role: string | null): Promise<{ id: string; number: string; role: string }> {
  return (await rpc('server_agent_tell', { p_user: userId, p_text: text, p_role: role ?? undefined }, SR)) as unknown as { id: string; number: string; role: string };
}
/** REQ-1174 (7221): a WhatsApp message from an Admin's own number is a Tell an agent request. handled false: not an Admin, carry on as usual. */
export async function agentTellWhatsapp(phone: string, text: string): Promise<{ handled: boolean; reply?: string }> {
  return (await rpc('server_agent_tell_whatsapp', { p_phone: phone, p_text: text }, SR)) as unknown as { handled: boolean; reply?: string };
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
/** REQ-1558 (8010): the agent's own name. */
export async function agentSetName(adminId: string, role: string, name: string, shown: boolean): Promise<void> {
  await rpc('server_agent_set_name', { p_admin: adminId, p_role: role, p_name: name, p_shown: shown }, SR);
}
/** REQ-856 (6341): one Admin step makes every agent account and its key. The secrets are made here and only their hashes go to the database; the lines are shown once. */
export async function agentSetup(adminId: string, roles: string[]): Promise<{ lines: string[] }> {
  const hashes: Record<string, { hash: string; prefix: string }> = {};
  const lines: string[] = [];
  for (const role of roles) {
    const secret = newSecret('cc_live_');
    hashes[role] = { hash: await sha256Hex(secret), prefix: secretPrefix(secret) };
    lines.push(`CARMA_KEY_${role.toUpperCase()}=${secret}`);
  }
  await rpc('server_agent_setup_make', { p_admin: adminId, p_hashes: hashes as never }, SR);
  return { lines };
}
/** REQ-1218 (7294): add or switch off an owner the agents report to on WhatsApp. Admin only (the database checks). */
export async function agentWaContactSave(adminId: string, p: { name?: string; phone?: string; id?: string; active?: boolean }): Promise<void> {
  await rpc('server_agent_wa_contact_save' as never, { p_admin: adminId, p } as never, SR);
}
/** The office PC's steps (next, finish, alive) behind the agent's own API key. */
export async function agentOp(hash: string, op: string, args: Record<string, unknown>, client: string): Promise<{ ok: boolean; status?: number; error?: string } & Record<string, unknown>> {
  return (await rpc('server_agent_op', { p_hash: hash, p_op: op, p_args: args as never, p_client: client }, SR)) as unknown as { ok: boolean; status?: number; error?: string } & Record<string, unknown>;
}
/** REQ-1341 (7560): what every agent did, handed over or failed at, newest first. The tools that change nothing are left out. */
export async function agentActivity(adminId: string, p: { role?: string; kind?: string; before?: string }): Promise<Activity> {
  const reads = TOOLS.filter((x) => x.readOnly).map((x) => x.name);
  const a = (await rpc('server_agent_activity', { p_admin: adminId, p: { ...p, reads } }, SR)) as unknown as Activity;
  return { ...a, rows: a.rows.map((r) => ({ ...r, what: activityWords(r, (n) => TOOLS.find((x) => x.name === n)?.title) })) };
}
/** REQ-1530 (7953): what the daily check found. wrong: the line an Admin calls no mistake. */
export async function agentReview(adminId: string, wrong?: string): Promise<Review> {
  return (await rpc('server_agent_review', { p_admin: adminId, p: wrong ? { wrong } : {} }, SR)) as unknown as Review;
}
/** REQ-1561 (8013): what our team tells customers, and an Admin's change to it. */
export async function agentKnowledge(adminId: string, p: Record<string, unknown> = {}): Promise<Knowledge> {
  return (await rpc('server_agent_knowledge' as never, { p_admin: adminId, p: p as Json } as never, SR)) as unknown as Knowledge;
}
/** Puts one agent action back. confirm false: only says what would change. */
export async function agentActionUndo(adminId: string, call: number, confirm: boolean): Promise<{ done: boolean; changes: Changes }> {
  return (await rpc('server_agent_action_undo', { p_admin: adminId, p_call: call, p_confirm: confirm }, SR)) as unknown as { done: boolean; changes: Changes };
}
