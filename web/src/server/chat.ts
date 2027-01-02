import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { env } from '@/lib/env';
import { getFacts } from '@/lib/site';
import { torontoInstant, torontoParts } from '@/lib/dates';
import { PAUSE } from '@/features/usage/model';
import { aiAnswer, knownAnswer, ownAiAnswer, ownAiFits, runAgent, type AgentDeps, type AgentResult, type ChatFacts, type QuoteResult, type SearchRow, type Turn } from '@/features/chat/agent';
import type { OwnFacts } from '@/features/auto-reply/own-booking';
import { planStep, readAsk, slotsOf } from '@/features/chat/rules';
import { typesOf, type ChatCard, type ChatUiShown, type ShownCar } from '@/features/chat/ui';
import { getFleet } from '@/lib/site';
import { photoSrc } from '@/lib/photo';
import { PERSON_TAIL, WAITING_TAIL } from '@/features/live/chat-words';
import { CALLBACK_WITH_NUMBER, ESCALATION_HOLD, escalationFor } from '@/features/chat/guardrails';
import { failureNote, handoffFor } from '@/features/chat/reply-path';

// Live chat (migration 0060): the assistant's dependencies on the real database and model. REQ-668 (5585): the chat
// purpose runs only on the server's own model (route local_only) and never on Gemini (chain.ts PRIVATE_PURPOSES). The facts are read once
// every few minutes per Worker instance; prices always come fresh from the pricing functions. 0370: a reply in seconds
// (12 seconds a model step at most), the small model, every failure recorded and shown to staff (a note in the chat and
// "AI replies paused: <reason>" in Live chat), never swallowed.
const SR = { role: 'service_role' as const };
let cache: { at: number; facts: ChatFacts & { budget?: Record<string, unknown> } } | null = null;

export async function chatFacts(): Promise<ChatFacts> {
  if (!cache || Date.now() - cache.at > 5 * 60_000) {
    // REQ-1145 (LC-1843, Dec 23): the read timed out once and the visitor was told nobody was there. The last facts still answer; with
    // none yet, one more try (the first one leaves the pages in the database's memory).
    const read = () => rpc('server_chat_facts', {}, SR) as unknown as Promise<ChatFacts>;
    const old = cache?.facts;
    const facts = await read().catch((e: unknown) => { if (!old) return read(); console.error('chat facts', e instanceof Error ? e.message : e); return null; });
    if (!facts) { cache = { at: Date.now() - 4 * 60_000, facts: old! }; return old!; }
    // REQ-831: how deposits are taken comes from the live settings, so the chat cannot say what the site no longer does
    facts.pay = ((await rpc('server_chat_pay_facts', {} as never, SR).catch(() => null)) as unknown as ChatFacts['pay'] | null) ?? undefined;
    if (facts.pay) facts.pay.debit_fee = await getFacts().then((x) => (x.debit_deposit_fee_bps ?? 0) > 0, () => false);
    facts.known = ((await rpc('server_site_knowledge' as never, {} as never, SR).catch(() => null)) as unknown as ChatFacts['known'] | null) ?? undefined;
    cache = { at: Date.now(), facts };
  }
  return cache.facts;
}

export interface VisitorMessageState { ok: boolean; error?: string; id?: number; status?: string; ai?: boolean; ai_reason?: string | null; facts_only?: boolean; model?: string; name?: string | null; email?: string | null; phone?: string | null; /** a phone we can call: left in the chat or on the renter's profile (7605) */ on_file?: boolean; page?: string | null; car?: string | null; history?: Turn[]; reason?: string | null }

/** A note in the conversation that only staff see (0370). */
export async function staffNote(token: string, note: string): Promise<void> {
  await rpc('server_chat_staff_note', { p_token: token, p_note: note }, SR).catch(() => undefined);
}

/** REQ-1095: the last resort before a person: Workers AI, one call, 5 s at most. None when AI is off here (fake host or no key; a person's chat is never stopped by the spend guard). */
async function aiFallback(): Promise<((system: string, user: string) => Promise<string | null>) | undefined> {
  if (env().LLM_PROVIDER === 'fake') return undefined;
  const { apiConf } = await import('@/integrations/ai/links');
  const conf = apiConf();
  if (!conf) return undefined;
  const { apiChat } = await import('@/integrations/ai/api');
  return async (system, user) => {
    const call = apiChat(conf, conf.textModel, { system, user, format: 'json', maxTokens: 220, temperature: 0.1, priority: 'person' }, 5000);
    const t0 = Date.now(), r = await Promise.race([call, new Promise<null>((ok) => setTimeout(() => ok(null), 5000))]);
    // REQ-1557: counted in Admin, Settings, Usage like every other AI call
    void rpc('server_ai_served' as never, { p: { purpose: 'customer_answer', provider: 'workers_ai', ok: !!r?.ok, reason: r ? (r.ok ? null : 'failed') : 'timeout', model: conf.textModel, ms: Date.now() - t0 } as unknown as Json } as never, SR).catch(() => undefined);
    return r && r.ok ? r.content : null;
  };
}

/** REQ-835: no model. The planner is plain code (features/chat/rules.ts); the price tools and the reply rules are unchanged.
 *  The same assistant answers the live chat and (REQ-1145) a text, an email or a Meta message. */
async function agentDeps(lead: AgentDeps['lead']): Promise<AgentDeps> {
  const min = torontoParts(new Date()).minutes;
  return {
    facts: { ...(await chatFacts()), now: `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}` },
    plan: planStep,
    read: readAsk,
    quote: async (vehicle, from, to) => (await rpc('quote_booking', { p_vehicle: vehicle, p_pickup: from, p_return: to, p_options: {} }, { role: 'anon' })) as unknown as QuoteResult,
    search: async (from, to, filters) => (await rpc('search_available', { p_pickup: from, p_return: to, p_filters: { ...filters, offerable: true } as Json }, { role: 'anon' })) as unknown as SearchRow[],
    lead,
    instant: torontoInstant,
    ai: await aiFallback()
  };
}

/** REQ-1145: the assistant's answer to one message that came by text, email or a Meta channel, or null (a person answers).
 *  It cannot start a booking request there: it points to the car's page instead. */
export async function channelAnswer(text: string, history: Turn[] = []): Promise<{ reply: string; model: string } | null> {
  const r = await runAgent(await agentDeps(async () => ({ ok: false, missing: 'a booking request sent on the car\'s page at carmacars.ca' })), { history, text, email: 'known', phone: 'known' });
  return r.reply ? { reply: r.reply, model: r.model ?? 'assistant' } : null;
}

/** REQ-1557: the website's AI on a renter's own booking, from that booking's facts only, or null (an agent answers). */
export async function ownBookingAi(text: string, facts: OwnFacts): Promise<string | null> {
  const ai = ownAiFits(text) ? await aiFallback() : undefined;
  return ai ? ownAiAnswer({ facts: await chatFacts(), ai }, text, facts) : null;
}

/** REQ-1158: "Talk to a person" asks the assistant (the model, Workers AI) first. It answers the visitor's last words from the site's
 *  facts and policies, once; when it cannot, when it already tried in this chat, or when there is nothing to answer yet, the chat goes to a
 *  person (the human request). Returns true when the assistant answered and the chat stays with it. */
export async function personFirst(token: string): Promise<boolean> {
  const poll = (await rpc('chat_poll', { p_token: token, p_after: 0 }, SR)) as unknown as { ok?: boolean; messages?: Array<{ sender: Turn['sender']; body: string }> };
  const msgs = poll.messages ?? [];
  if (!poll.ok || msgs.some((m) => m.sender === 'ai' && m.body.includes(PERSON_TAIL))) return false;
  const visitor = msgs.filter((m) => m.sender === 'visitor');
  if (!visitor.length) return false;
  const t0 = Date.now();
  const deps = await agentDeps(async () => ({ ok: false }));
  const text = visitor.slice(-2).map((m) => m.body).join(' ');
  const reply = await aiAnswer(deps, { history: msgs.map((m) => ({ sender: m.sender, body: m.body })), text }).catch(() => null);
  if (!reply) return false;
  await rpc('server_chat_ai_reply', { p_token: token, p: { body: `${reply} ${PERSON_TAIL}`, neurons: 0, model: 'person-ai', ok: true, duration_ms: Date.now() - t0, meta: { person_first: true } } as unknown as Json }, SR);
  return true;
}

/** REQ-1316: a phone call asked for in the chat becomes an urgent To do with the number at once (7605). asked false: a number was just
 *  left, it counts only when a call was asked for before. A failure never stops the chat: the hand-over alerts staff as well. */
export async function raiseCallback(token: string, asked: boolean, ip: string | null): Promise<{ phone?: boolean }> {
  try { return (await rpc('server_chat_callback', { p_token: token, p_asked: asked, p_ip: ip ?? undefined }, SR)) as unknown as { phone?: boolean }; }
  catch (e) { console.error('chat callback', e instanceof Error ? e.message : e); return {}; }
}

/** REQ-1429: what this visitor liked and turned down, and keeps what they ask for now. Never stops an answer. */
export interface ChatPicks { ok: boolean; liked: string[]; passed: string[]; liked_names: string[]; passed_names: string[]; wants: Record<string, unknown> }
async function chatPicks(token: string, wants: Record<string, unknown> = {}): Promise<ChatPicks | null> {
  return (rpc('server_chat_picks', { p_token: token, p_wants: wants as unknown as Json }, SR) as unknown as Promise<ChatPicks>)
    .catch((e: unknown) => { console.error('chat picks', e instanceof Error ? e.message : e); return null; });
}

/** REQ-1429: the car type buttons of a new chat. */
export const chatTypes = () => chatFacts().then((f) => typesOf(f.fleet), () => [] as string[]);

/** REQ-1429: what the message keeps to draw under the answer: each car's photo and figures, and the car types to pick from. */
async function shownUi(ui: { cars?: ShownCar[]; ask?: Array<'dates' | 'type'> } | undefined, f: ChatFacts): Promise<ChatUiShown | undefined> {
  if (!ui) return undefined;
  const site = ui.cars?.length ? await getFleet().catch(() => []) : [];
  const cars = (ui.cars ?? []).flatMap((s): ChatCard[] => {
    const c = f.fleet.find((x) => x.slug === s.slug);
    if (!c) return [];
    const cover = site.find((x) => x.slug === s.slug)?.cover;
    return [{ ...s, name: c.name, code: c.code, photo: cover ? photoSrc(cover) : null, daily_cents: c.daily_rate_cents, seats: c.seats, cls: c.class.charAt(0).toUpperCase() + c.class.slice(1), deposit_cents: s.deposit_cents ?? c.deposit_cents }];
  });
  return { ...(cars.length ? { cars } : {}), ...(ui.ask ? { ask: ui.ask, ...(ui.ask.includes('type') ? { types: typesOf(f.fleet) } : {}) } : {}) };
}

/** The assistant answers one visitor message: a reply stored for the visitor, or a hand-over to a person. */
export async function answer(token: string, st: VisitorMessageState, text: string): Promise<AgentResult> {
  const t0 = Date.now();
  let picks: ChatPicks | null = null;
  const deps = await agentDeps(async (a) => {
    // REQ-1429: Sales reads on the request which cars the visitor liked and turned down
    const said = [picks?.liked_names.length ? `Liked in chat: ${picks.liked_names.join(', ')}.` : '', picks?.passed_names.length ? `Not for them: ${picks.passed_names.join(', ')}.` : ''];
    const note = [a.note, ...said].filter(Boolean).join(' ');
    return (await rpc('server_chat_lead', { p_token: token, p: { ...a, ...(note ? { note } : {}) } as unknown as Json }, SR)) as unknown as { ok: boolean; missing?: string; reference?: string };
  });
  const input = { history: st.history ?? [], text, page: st.page, car: st.car, name: st.name, email: st.email, phone: st.phone };
  const slots = slotsOf(deps.facts, input);
  picks = await chatPicks(token, { class: slots.cls, seats: slots.seats, from: slots.range?.from, to: slots.range?.to });
  const result = await runAgent(deps, { ...input, liked: picks?.liked, passed: picks?.passed });
  if (result.meta.ui) result.meta.ui = await shownUi(result.meta.ui, deps.facts);
  const usage = { neurons: result.neurons, model: result.model ?? st.model, ok: result.ok, error: result.error, duration_ms: Date.now() - t0 };
  if (result.reply) {
    await rpc('server_chat_ai_reply', { p_token: token, p: { body: result.reply, car: result.meta.car, meta: result.meta, ...usage } as unknown as Json }, SR);
  } else {
    await rpc('server_chat_ai_reply', { p_token: token, p: { body: null, ...usage } as unknown as Json }, SR);
    const h = handoffFor(result);
    if (h.note) await staffNote(token, h.note);
    // Workers AI refused for its daily allowance (quota): the visitor reads that the assistant rests (the usage guard, 0080).
    // REQ-668 (5585): only an escalation keeps the chat with a person; any other hand-over tries the assistant again on
    // the visitor's next message.
    // REQ-1145: an escalation the site can say something useful about answers at once (a visitor we can reach later only, so
    // the "team away, leave your details" line still shows to the others); staff are alerted either way.
    const hold = h.hold && (st.email || st.phone || h.holdAlways) ? (h.callback && (st.phone || st.on_file) ? CALLBACK_WITH_NUMBER : h.hold) : null;
    await rpc('server_chat_handoff', { p_token: token, p_reason: h.reason, p_escalate: h.escalate, ...(h.quota ? { p_message: PAUSE.chat } : hold ? { p_message: hold } : {}) }, SR);
  }
  return result;
}

/** REQ-1145: a chat that waits for a person (nobody took it, or an office agent holds it) still gets the site's own answer to a question the
 *  policies cover, with no model and no price. The person's To do stays; anything else is left to the person. */
export async function answerWaiting(token: string, st: VisitorMessageState, text: string): Promise<boolean> {
  const t0 = Date.now();
  if (escalationFor(text) === 'callback') {
    await rpc('server_chat_ai_reply', { p_token: token, p: { body: st.phone || st.on_file ? CALLBACK_WITH_NUMBER : ESCALATION_HOLD.callback, facts_only: true, neurons: 0, model: 'policy', ok: true, duration_ms: Date.now() - t0, meta: { faq: 'callback', waiting: true } } as unknown as Json }, SR);
    return true;
  }
  const a = knownAnswer(await chatFacts(), { text, history: st.history ?? [] });
  if (!a) return false;
  await rpc('server_chat_ai_reply', { p_token: token, p: { body: `${a.reply} ${WAITING_TAIL}`, facts_only: true, neurons: 0, model: 'policy', ok: true, duration_ms: Date.now() - t0, meta: { faq: a.topic, waiting: true } } as unknown as Json }, SR);
  return true;
}

/** The assistant could not run at all (an error before or around the model): recorded, a note for staff, a person. */
export async function answerFailed(token: string, st: VisitorMessageState, e: unknown): Promise<void> {
  const msg = (e instanceof Error ? e.message : String(e)).slice(0, 300);
  console.error('chat assistant', msg);
  await rpc('server_chat_ai_reply', { p_token: token, p: { body: null, neurons: 0, model: st.model ?? 'local', ok: false, error: `error: ${msg}` } as unknown as Json }, SR).catch(() => undefined);
  await staffNote(token, failureNote(msg));
  await rpc('server_chat_handoff', { p_token: token, p_reason: 'the assistant is not available' }, SR);
}
