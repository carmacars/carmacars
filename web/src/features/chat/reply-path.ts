// Live chat (0370): what happens when the assistant does not reply, in words for the visitor's hand-over and a note
// for staff. Pure, unit tested (reply-path.test.ts); web/src/server/chat.ts and /api/chat use it.
import type { AgentResult } from './agent.ts';
import { ESCALATION_HOLD } from './guardrails.ts';

export const QUOTA_REASON = 'the assistant is off for today (daily included AI usage reached)';

/** A note staff read in the conversation when the assistant failed. */
export const failureNote = (msg: string) => `The assistant could not reply (${msg.replace(/\s+/g, ' ').slice(0, 200)}). Live chat shows "AI replies paused" until a reply works again. Please answer the visitor.`;

/** A note staff read when the assistant did not run for this message (its budget or setting). */
export const pausedNote = (reason: string) => `AI replies paused: ${reason}. Please answer the visitor.`;

/** The hand-over for a result without a reply: the reason staff see, whether it is the day's allowance, a note when it
 *  failed, and whether it is an escalation (REQ-668: a person is required, so the chat waits for one; any other
 *  hand-over goes back to the assistant on the visitor's next message). */
export function handoffFor(r: Pick<AgentResult, 'ok' | 'error' | 'handoff'>): { reason: string; quota: boolean; note: string | null; escalate: boolean; hold?: string; holdAlways?: boolean; callback?: boolean } {
  if (r.error?.startsWith('quota')) return { reason: QUOTA_REASON, quota: true, note: pausedNote('today\'s free AI allowance for live chat is used'), escalate: false };
  if (!r.ok) return { reason: r.handoff?.reason ?? 'the assistant is not available', quota: false, note: failureNote(r.error ?? 'no answer from the model'), escalate: false };
  const why = r.handoff?.escalation;
  return { reason: r.handoff?.reason ?? 'the assistant handed over', quota: false, note: null, escalate: !r.handoff?.retry, ...(why && ESCALATION_HOLD[why] ? { hold: ESCALATION_HOLD[why], ...(why === 'callback' ? { holdAlways: true, callback: true } : why === 'pickup' || why === 'repeat' ? { holdAlways: true } : {}) } : {}) };
}
