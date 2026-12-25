import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { closest, pickAnswer, AI_LABEL } from '@/features/auto-reply/faq';
import { escalationFor, needsPerson as beyondRules, isOwnCase } from '@/features/chat/guardrails';
import { dress, planReply, type MissedCall, type MissedPlan } from '@/features/phone/missed-reply';
import { faqEntries } from '@/server/auto-reply';
import { sendTexts } from '@/server/phone';

// REQ-1357: missed calls and voicemails answered. The database says which are due and what our records know (7573); planReply decides in
// plain code; a question it has no answer for goes to the FAQ, then to the live chat's assistant, and what neither knows to a person.
const SR = { role: 'service_role' as const };

/** What the FAQ or the assistant says to a voicemail's question, or null. Never for the caller's own case or one a person answers. */
async function ask(text: string): Promise<{ answer: string; how: 'faq' | 'assistant' } | null> {
  if (isOwnCase(text) || beyondRules(text) || escalationFor(text)) return null;
  const entries = closest(text, await faqEntries());
  const a = entries.length ? pickAnswer(text, entries, 'sms') : null;
  if (a?.confident) return { answer: a.answer.replace(AI_LABEL.sms.before, '').replace(AI_LABEL.sms.after, ''), how: 'faq' };
  const { channelAnswer } = await import('@/server/chat');
  const c = await channelAnswer(text).catch(() => null);
  return c ? { answer: c.reply, how: 'assistant' } : null;
}

/** Every missed call that is due gets its reply or a person. A failure of one leaves it for the next run and never stops the others. */
export async function runMissedCalls(): Promise<Record<string, unknown>> {
  const due = (await rpc('server_missed_call_due', { p_limit: 10 }, SR)) as unknown as MissedCall[];
  let sent = 0, person = 0;
  for (const c of due) {
    try {
      let p: MissedPlan = planReply(c);
      let how = 'code';
      if (p.ask && c.voicemail) {
        const a = await ask(c.voicemail).catch(() => null);
        if (a) { p = { ...p, answer: dress(c, `${p.callBack ? 'A person on our team will call you back. ' : ''}${a.answer} Reply here if you need anything else.`), person: p.callBack, why: p.callBack ? p.why : null }; how = a.how; }
        else if (p.person) how = 'person';
      }
      const r = (await rpc('server_missed_call_done', { p: { id: c.id, claim: c.claim, answer: p.answer, how, topic: p.topic, person: p.person, urgent: p.urgent, why: p.why } as unknown as Json }, SR)) as unknown as { send?: Array<{ id: string; to: string; body: string }> };
      if (p.person) person++;
      // refused for good: the database gives the call to a person (missed_call_text_lost)
      if (r.send?.length && (await sendTexts(r.send))[0]?.ok) sent++;
    } catch (e) { console.error('missed call reply', e instanceof Error ? e.message.slice(0, 200) : 'failed'); }
  }
  return { due: due.length, sent, person };
}
