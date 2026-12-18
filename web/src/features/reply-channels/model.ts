// REQ-1173 (7219): the reply channel matrix: one row a channel, and the one word that says how it is doing. Pure, so the page and the unit test share it.
export interface ChannelRow {
  channel: string; label: string; on: boolean; connected: boolean; missing: string | null; last_in: string | null; last_reply: string | null;
  code_7d: number; assistant_7d: number; person_7d: number; unanswered: number;
  probe: { ok: boolean; by: string | null; ms: number | null; note: string | null; at: string } | null;
}
export type ChannelState = 'off' | 'not_connected' | 'unanswered' | 'check_failed' | 'ok';
export const STATE_LABEL: Record<ChannelState, string> = { off: 'Off', not_connected: 'Not connected', unanswered: 'Customers waiting', check_failed: 'Test failed', ok: 'Answering' };
/** The badge key (features/admin/ui.tsx) of each state. */
export const STATE_TONE: Record<ChannelState, string> = { off: 'cancelled', not_connected: 'needs_review', unanswered: 'failed', check_failed: 'failed', ok: 'approved' };

/** What needs a person first: customers waiting, then a failed test, then a channel that cannot answer at all. */
export function channelState(c: ChannelRow): ChannelState {
  if (!c.on) return 'off';
  if (!c.connected) return 'not_connected';
  if (c.unanswered > 0) return 'unanswered';
  if (c.probe && !c.probe.ok) return 'check_failed';
  return 'ok';
}
export const needsPerson = (rows: ChannelRow[]): number => rows.filter((c) => ['unanswered', 'check_failed'].includes(channelState(c))).length;
