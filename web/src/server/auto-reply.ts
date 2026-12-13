import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { fill, getBlocks, getTokens } from '@/lib/site';
import { closest, isQuestion, needsPerson, pickAnswer, type Channel, type FaqEntry } from '@/features/auto-reply/faq';

// AI auto-replies (release 36, migration 2110): one incoming question on one channel. The database says whether the site may
// answer (the channel on, the sender's answers of the day, a person not already talking with them, the AI switched on); any failure there means no answer (fail closed: never past the free tier). The FAQ entries closest to the
// question is picked in plain code (faq.ts pickAnswer, REQ-835, no model); the database records what was
// done and decides the rest (a text held for the quiet hours, a To do for staff when the model is not sure). The caller
// sends what comes back on its channel (sendSms, the email reply, the Meta message).
const SR = { role: 'service_role' as const };
interface Gate { allowed: boolean; reason?: string; model?: string; min_confidence?: number; handoff_text?: string | null; brand?: string }
export interface Outcome { status: 'sent' | 'queued' | 'handoff' | 'skipped' | 'failed'; answer: string | null; reason: string | null; send: Array<{ id: string; to: string; body: string }>; handoff_text?: string | null }

let faqCache: { at: number; rows: FaqEntry[] } | null = null;
const strip = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
/** The site's FAQ (the FAQ page's groups and the owners' FAQ), the {{tokens}} filled, read every 10 minutes at most. */
export async function faqEntries(): Promise<FaqEntry[]> {
  if (faqCache && Date.now() - faqCache.at < 10 * 60_000) return faqCache.rows;
  const [blocks, t] = await Promise.all([getBlocks(), getTokens()]);
  const F = (s: string) => { try { return fill(s, t); } catch { return s.replace(/\{\{\w+\}\}/g, ''); } };
  const rows: FaqEntry[] = [];
  for (const b of blocks.filter((x) => x.kind === 'faq')) {
    const items = (b.data.items as Array<{ question?: string; answer?: string }> | undefined) ?? [];
    items.forEach((q, i) => { if (q.question && q.answer) rows.push({ key: `${b.key}#${i + 1}`, q: strip(F(q.question)), a: strip(F(q.answer)) }); });
  }
  faqCache = { at: Date.now(), rows };
  return rows;
}

async function record(p: Record<string, unknown>): Promise<Outcome> {
  const r = (await rpc('server_auto_reply_record', { p: p as Json }, SR)) as unknown as { status: Outcome['status']; reason: string | null; send?: Outcome['send']; handoff_text?: string | null };
  return { status: r.status, answer: r.status === 'sent' || r.status === 'queued' ? String(p.answer ?? '') || null : null, reason: r.reason, send: r.send ?? [], handoff_text: r.handoff_text ?? null };
}

/** Answers one question when the site may, or hands it to staff. Never throws: a failure is recorded and nothing is sent. */
export async function autoReply(channel: Channel, sender: string, question: string): Promise<Outcome> {
  const text = question.replace(/\s+/g, ' ').trim().slice(0, 1000);
  const base = { channel, sender, question: text };
  try {
    if (!isQuestion(text)) return { status: 'skipped', answer: null, reason: 'not a question', send: [] };
    let gate: Gate;
    try { gate = (await rpc('server_auto_reply_gate', { p: { channel, sender } }, SR)) as unknown as Gate; }
    catch { return { status: 'skipped', answer: null, reason: 'the gate could not be read', send: [] }; }
    if (!gate?.allowed) {
      // off or no room: recorded only when it matters to staff (the allowance or the daily cap), never the sender told
      if (gate?.reason && !/off in Program settings|unknown channel/.test(gate.reason)) await record({ ...base, status: 'skipped', reason: gate.reason }).catch(() => undefined);
      return { status: 'skipped', answer: null, reason: gate?.reason ?? 'not allowed', send: [] };
    }
    // REQ-266: a booking, payment or complaint is a person's job, never an automatic answer
    if (needsPerson(text)) return await record({ ...base, answer: '', confident: false, reason: 'a booking, payment or complaint goes to a person' });
    const entries = closest(text, await faqEntries());
    // nothing in the FAQ is close: no model call at all, straight to staff
    if (!entries.length) return await record({ ...base, answer: '', confident: false, reason: 'no FAQ entry is close to it' });
    // REQ-835: plain code picks the FAQ entry (faq.ts pickAnswer); no model, so nothing waits and nothing fails slowly
    const a = pickAnswer(text, entries, channel);
    return await record({ ...base, model: 'rules', neurons: 0, duration_ms: 0, ok: true, error: null, answer: a.answer, confident: a.confident, confidence: a.confidence, faq: a.faq });
  } catch (e) {
    console.error('auto-reply', e instanceof Error ? e.message.slice(0, 200) : e);
    return { status: 'failed', answer: null, reason: 'error', send: [] };
  }
}

/** The live chat's assistant answers only while AI auto-replies are on for the chat (and the chat's own switch, 0060). */
export async function chatAutoReplyOn(): Promise<boolean> {
  try { return (await rpc('server_auto_reply_chat_on', {}, SR)) === true; } catch { return true; }
}
