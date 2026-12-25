import 'server-only';
import { ownerEmailReply } from '@/features/owner-help/help';
import { rpc } from '@/lib/db/repo';

// REQ-1374: an email from an owner of ours gets the owner list's answer, or their own next step, once per email (its message
// id), whichever inbox it reaches us by. The answer goes only to the address on the owner's file.
export async function ownerEmailAnswer(from: string, subject: string, text: string, ref: string, files: boolean): Promise<{ owner: boolean; answered: boolean }> {
  const own = ownerEmailReply(subject, text, files);
  try {
    return (await rpc('server_owner_email_answer', { p: { email: from.toLowerCase(), subject: subject.replace(/^(re|fwd?):\s*/i, '').slice(0, 200), ref,
      ...(own?.re ? { re: own.re } : {}), ...(own?.reply.kind === 'answer' ? { answer: own.reply.text } : own ? { next: true } : {}) } }, { role: 'service_role' })) as unknown as { owner: boolean; answered: boolean };
  } catch (e) { console.error('owner email answer', e instanceof Error ? e.message.slice(0, 200) : 'failed'); return { owner: false, answered: false }; }
}
