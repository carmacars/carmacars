import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { fill, getBlocks, getTokens } from '@/lib/site';
import { ownAnswer, ownTopic, type OwnFacts } from '@/features/auto-reply/own-booking';
import { closest, labelled, needsPerson, notRenting, pickAnswer, warnUnheld, worthAnswering, type Channel, type FaqEntry } from '@/features/auto-reply/faq';

// AI auto-replies (release 36, migration 2110): one incoming question on one channel. The database says whether the site may
// answer (the channel on, the sender's answers of the day, a person not already talking with them, the AI switched on); any failure there means no answer (fail closed: never past the free tier). The FAQ entries closest to the
// question is picked in plain code (faq.ts pickAnswer, REQ-835, no model); the database records what was
// done and decides the rest (a text held for the quiet hours, a To do for staff when the model is not sure). The caller
// sends what comes back on its channel (sendSms, the email reply, the Meta message).
const SR = { role: 'service_role' as const };
interface Gate { allowed: boolean; reason?: string; model?: string; min_confidence?: number; handoff_text?: string | null; brand?: string }
export interface Outcome { status: 'sent' | 'queued' | 'handoff' | 'skipped' | 'failed'; answer: string | null; reason: string | null; send: Array<{ id: string; to: string; body: string }>; handoff_text?: string | null }

let faqCache: { at: number; rows: FaqEntry[]; /** REQ-1561: what our team tells customers */ known: FaqEntry[] } | null = null;
/** Somebody who tells us something (the car is back, something was left in it) needs more than a line from the list. */
const ABOUT_THEM = /\b(my|i've|i'm|left|brought|sent)\b/i;
const strip = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
/** The site's FAQ (the FAQ page's groups and the owners' FAQ), the {{tokens}} filled, read every 10 minutes at most. */
export async function faqEntries(): Promise<FaqEntry[]> { return (await faqRead()).rows; }
async function faqRead(): Promise<{ rows: FaqEntry[]; known: FaqEntry[] }> {
  if (faqCache && Date.now() - faqCache.at < 10 * 60_000) return faqCache;
  const [blocks, t] = await Promise.all([getBlocks(), getTokens()]);
  const F = (s: string) => { try { return fill(s, t); } catch { return s.replace(/\{\{\w+\}\}/g, ''); } };
  const rows: FaqEntry[] = [];
  for (const b of blocks.filter((x) => x.kind === 'faq')) {
    const items = (b.data.items as Array<{ question?: string; answer?: string }> | undefined) ?? [];
    items.forEach((q, i) => { if (q.question && q.answer) rows.push({ key: `${b.key}#${i + 1}`, q: strip(F(q.question)), a: strip(F(q.answer)) }); });
  }
  const list = ((await rpc('server_site_knowledge' as never, {} as never, SR).catch(() => null)) ?? []) as unknown as Array<{ id: string; ask: string; answer: string }>;
  const known = list.filter((k) => !ABOUT_THEM.test(k.ask)).map((k) => ({ key: `known#${k.id}`, q: k.ask, a: k.answer }));
  faqCache = { at: Date.now(), rows, known };
  return faqCache;
}

async function record(p: Record<string, unknown>): Promise<Outcome> {
  const r = (await rpc('server_auto_reply_record', { p: p as Json }, SR)) as unknown as { status: Outcome['status']; reason: string | null; send?: Outcome['send']; handoff_text?: string | null };
  return { status: r.status, answer: r.status === 'sent' || r.status === 'queued' ? String(p.answer ?? '') || null : null, reason: r.reason, send: r.send ?? [], handoff_text: r.handoff_text ?? null };
}

/** REQ-1500: STOP on WhatsApp is kept, and the follow-ups (app.chase_rows) write to that number no more. */
export async function whatsappStop(sender: string, text: string): Promise<boolean> {
  if (!/^\W*(stop|stopall|unsubscribe)\W*$/i.test(text)) return false;
  await record({ channel: 'whatsapp', sender, question: text.trim().slice(0, 40), status: 'skipped', reason: 'asked for no more messages' });
  return true;
}

/** REQ-1536: WhatsApp may hide a person's number (they use a username): there is no conversation to put it in, so a person gets a To do. */
export async function whatsappNoNumber(text: string, id: string): Promise<void> {
  await record({ channel: 'whatsapp', sender: `a person whose number WhatsApp hides (message ${id.slice(-8)})`, question: text.slice(0, 1000), answer: '', confident: false, reason: 'their number is hidden, so the site cannot answer: answer in the WhatsApp app' });
}

/** Answers one question when the site may, or hands it to staff. Never throws: a failure is recorded and nothing is sent. */
export async function autoReply(channel: Channel, sender: string, question: string, { ownOnly = false, booking }: { ownOnly?: boolean; /** the portal: the booking the message is on */ booking?: string } = {}): Promise<Outcome> {
  const text = question.replace(/\s+/g, ' ').trim().slice(0, 1000);
  const base = { channel, sender, question: text, ...(booking ? { booking } : {}) };
  try {
    // REQ-1145: any real message (not "ok", "thanks" or STOP) may get an answer, not only a question word; unsure goes to a person
    if (!worthAnswering(text) && !ownTopic(text)) return { status: 'skipped', answer: null, reason: 'not a question', send: [] };
    let gate: Gate;
    try { gate = (await rpc('server_auto_reply_gate', { p: { channel, sender } }, SR)) as unknown as Gate; }
    catch { return { status: 'skipped', answer: null, reason: 'the gate could not be read', send: [] }; }
    if (!gate?.allowed) {
      // off or no room: recorded only when it matters to staff (the allowance or the daily cap), never the sender told
      if (gate?.reason && !/off in Program settings|unknown channel/.test(gate.reason)) await record({ ...base, status: 'skipped', reason: gate.reason }).catch(() => undefined);
      return { status: 'skipped', answer: null, reason: gate?.reason ?? 'not allowed', send: [] };
    }
    // REQ-1463: first the code that reads their own booking; a renter with one goes on to an agent, not to the general answers
    const facts = (await rpc('server_own_booking', { p: { channel, sender, ...(booking ? { booking } : {}) } }, SR).catch(() => null)) as unknown as OwnFacts | null, own = ownAnswer(text, facts);
    if (own) return await record({ ...base, model: 'own-booking', neurons: 0, duration_ms: 0, ok: true, error: null, answer: own, confident: true, confidence: 1, faq: [] });
    // REQ-1557: then the website's AI with the same facts, when the message asks a fact and nothing else; not sure: the agent has it
    if (facts?.number) {
      const t0 = Date.now(), { ownBookingAi } = await import('@/server/chat');
      const ai = await ownBookingAi(text, facts).catch(() => null);
      if (ai) return await record({ ...base, model: 'own-ai', neurons: 0, duration_ms: Date.now() - t0, ok: true, error: null, answer: ai, confident: true, confidence: 1, faq: [] });
    }
    if (ownOnly) return { status: 'skipped', answer: null, reason: 'an agent answers a renter with a booking', send: [] };
    // REQ-266: a booking, payment or complaint is a person's job, never an automatic answer
    if (needsPerson(text, !!facts)) return await record({ ...base, answer: '', confident: false, reason: 'a booking, payment or complaint goes to a person' });
    // REQ-835: plain code picks the FAQ entry (faq.ts pickAnswer); no model, so nothing waits and nothing fails slowly
    // the FAQ page first, then what our team tells customers: together, two lines that say the same would each make the other unsure
    const { rows, known } = await faqRead(), entries = closest(text, rows);
    const a = [entries, closest(text, known)].map((e) => (e.length ? pickAnswer(text, e, channel) : null)).find((x) => x?.confident);
    if (a?.confident) return await record({ ...base, model: 'rules', neurons: 0, duration_ms: 0, ok: true, error: null, answer: facts?.number ? a.answer : warnUnheld(a.answer, channel), confident: true, confidence: a.confidence, faq: a.faq });
    // REQ-1145: then the live chat's assistant (its rules, prices from the pricing functions, Workers AI last); unsure: a person
    if (notRenting(text)) return await record({ ...base, answer: '', confident: false, reason: 'about their own car or their own offer, not a rental: an agent answers' });
    const t0 = Date.now();
    const { channelAnswer } = await import('@/server/chat');
    // REQ-1529: what was said on this channel in the last three days: "Jan 9 to 11" after "when is the Mustang free" is about the Mustang
    const history = (await rpc('server_channel_history', { p: { channel, sender } }, SR).catch(() => [])) as unknown as Array<{ sender: 'visitor' | 'ai'; body: string }>;
    const c = await channelAnswer(text, Array.isArray(history) ? history : []).catch(() => null);
    if (c) return await record({ ...base, model: c.model, neurons: 0, duration_ms: Date.now() - t0, ok: true, error: null, answer: facts?.number ? labelled(c.reply, channel) : warnUnheld(labelled(c.reply, channel), channel), confident: true, confidence: 1, faq: [] });
    return await record({ ...base, answer: '', confident: false, reason: entries.length ? 'neither the FAQ nor the assistant is sure' : 'no FAQ entry is close to it and the assistant is not sure' });
  } catch (e) {
    console.error('auto-reply', e instanceof Error ? e.message.slice(0, 200) : e);
    return { status: 'failed', answer: null, reason: 'error', send: [] };
  }
}

export interface Ack { sent: boolean; text?: string | null; answer: boolean; own?: boolean; why?: string | null }
/** REQ-1145 step 1: the instant fixed reply (6780 app.inbound_ack). Text and email go out from the database (the REQ-1104
 *  confirmation); for Messenger, Instagram and WhatsApp the line comes back to be sent by the caller. answer: may step 2 run
 *  (not for a renter with a live booking, staff, an owner or a machine). own: they have a live booking, which code may answer from. Never throws. */
export async function inboundAck(channel: Channel, sender: string, name: string | null, body: string): Promise<Ack> {
  try { return (await rpc('server_inbound_ack', { p: { channel, sender, name, body: body.slice(0, 1000) } as Json }, SR)) as unknown as Ack; }
  catch (e) { console.error('inbound ack', e instanceof Error ? e.message.slice(0, 200) : e); return { sent: false, answer: true }; }
}

/** The live chat's assistant answers only while AI auto-replies are on for the chat (and the chat's own switch, 0060). */
export async function chatAutoReplyOn(): Promise<boolean> {
  try { return (await rpc('server_auto_reply_chat_on', {}, SR)) === true; } catch { return true; }
}
