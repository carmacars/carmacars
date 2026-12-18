import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { closest, pickAnswer, type Channel } from '@/features/auto-reply/faq';
import { faqEntries } from '@/server/auto-reply';
import type { ChannelRow } from '@/features/reply-channels/model';

// REQ-1173 (7220): the reply channel matrix and its daily live check. The check runs the answer path every channel shares
// (the FAQ in code, then the chat assistant) on a test question and records, for each channel, whether it answered and who.
const SR = { role: 'service_role' as const };
const TEST_QUESTION = 'How do I book a car and what do I need?';

export async function replyMatrix(): Promise<ChannelRow[]> {
  return (await rpc('server_reply_channel_matrix', {}, SR)) as unknown as ChannelRow[];
}

/** One live check of every channel. Never throws; returns the rows it recorded. */
export async function runReplyProbe(): Promise<{ recorded: number; results: Array<{ channel: string; ok: boolean; by: string | null; ms: number; note: string | null }> }> {
  const matrix = await replyMatrix();
  const entries = closest(TEST_QUESTION, await faqEntries().catch(() => []));
  let assistant: { reply: string } | null | undefined;
  const results: Array<{ channel: string; ok: boolean; by: string | null; ms: number; note: string | null }> = [];
  for (const c of matrix) {
    const t0 = Date.now();
    if (!c.on || !c.connected) { results.push({ channel: c.channel, ok: false, by: null, ms: 0, note: !c.on ? 'Switched off in Program settings' : `Not connected: ${c.missing ?? 'a sign-in is missing'}` }); continue; }
    const a = entries.length ? pickAnswer(TEST_QUESTION, entries, c.channel as Channel) : null;
    if (a?.confident) { results.push({ channel: c.channel, ok: true, by: 'code', ms: Date.now() - t0, note: null }); continue; }
    if (assistant === undefined) {
      const { channelAnswer } = await import('@/server/chat');
      assistant = await channelAnswer(TEST_QUESTION).catch(() => null);
    }
    results.push(assistant?.reply ? { channel: c.channel, ok: true, by: 'assistant', ms: Date.now() - t0, note: null } : { channel: c.channel, ok: false, by: null, ms: Date.now() - t0, note: 'Neither the FAQ nor the assistant answered the test question' });
  }
  const recorded = Number(await rpc('server_reply_probe_record', { p: { results } as unknown as Json }, SR).catch(() => 0));
  return { recorded, results };
}
