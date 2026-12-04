import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { door } from '@/server/door';
import { contactsBook, phoneLine, quoAccount, webhookSecrets } from '@/integrations/phone';
import { listDeliveries, listWebhooks } from '@/features/phone/quo-api';
import { WINDOW_MINUTES, findOurWebhook, judgeWebhook } from '@/features/phone/webhook-health';
import { syncContacts, type Due, type SyncDb } from '@/features/phone/quo-contacts';
import { textGenerator } from '@/integrations/llm';
import { isLate, parseQuoEvent, transcriptText, verifyQuoSignature, type PhoneEvent } from '@/features/phone/webhook';

// The business phone line (migration 0085): what the Worker does with Quo. The database decides (matching, the
// missed-call rule, opt-outs, templates, who may do what); this file verifies deliveries, sends texts through Quo from
// the CarmaCars number and calls Workers AI for drafts and summaries within the database's allowance.
const SR = { role: 'service_role' as const };
type Send = { id: string; to: string; body: string };

let ours: { at: number; n: string | null } | null = null;
async function ourNumber(): Promise<string | null> {
  if (!ours || Date.now() - ours.at > 5 * 60_000) {
    const s = (await rpc('site_settings_public', {} as never, { role: 'anon' })) as unknown as { phone?: string | null } | null;
    ours = { at: Date.now(), n: s?.phone ?? null };
  }
  return ours.n;
}

/** Sends texts the database released (status sending) and reports each result back. */
export async function sendTexts(rows: Send[], from?: string | null): Promise<Array<{ id: string; ok: boolean; error?: string }>> {
  const line = phoneLine();
  const sender = from ?? (await ourNumber());
  const out: Array<{ id: string; ok: boolean; error?: string }> = [];
  for (const r of rows) {
    const res = sender ? await line.sendText({ from: sender, to: r.to, body: r.body }) : { ok: false, id: null, error: 'The CarmaCars number is not set (Site settings, Phone)', permanent: false };
    await rpc('server_phone_sent', { p: { id: r.id, ok: res.ok, quo_id: res.id, error: res.error ?? null, permanent: !!res.permanent } as unknown as Json }, SR);
    out.push({ id: r.id, ok: res.ok, error: res.error });
  }
  return out;
}

export interface WebhookResult { status: number; body: Record<string, unknown>;
  /** r36 (2110): work after the answer to Quo (the AI auto-reply to an FAQ question texted in), run by the route with after() */
  followUp?: () => Promise<void> }

/** One delivery from Quo: verified on the raw body, read, recorded; a missed-call text is sent at once. */
export async function handleQuoWebhook(raw: string, header: (n: string) => string | null): Promise<WebhookResult> {
  const v = await verifyQuoSignature(raw, header, webhookSecrets());
  if (!v.ok) return { status: 401, body: { error: 'invalid signature' } };
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return { status: 400, body: { error: 'not JSON' } }; }
  const ev: PhoneEvent | null = parseQuoEvent(body, v.id ?? header('webhook-id'), await ourNumber());
  if (!ev) return { status: 200, body: { ignored: 'not an event' } };
  const r = (await rpc('server_phone_event', { p: ev as unknown as Json }, SR)) as unknown as { ok: boolean; send?: Send[]; duplicate?: boolean; ignored?: string };
  // 2026-12-04 (REQ-707): an event Quo delivers late (its retries, or the failed deliveries sent again after the Nov 27 to
  // Dec 4 outage) is recorded only: the text it queued (a STOP or START confirmation, or a missed-call text when that is
  // on) is closed unsent, never sent days late
  if (r.send?.length) {
    if (isLate(ev.at)) for (const x of r.send) await rpc('server_phone_sent', { p: { id: x.id, ok: false, quo_id: null, error: 'not sent: stale, Quo delivered this event late', permanent: true } as unknown as Json }, SR);
    else await sendTexts(r.send);
  }
  // 5350 (REQ-038): an Interac text to the Quo line that money arrived is matched to its booking for Finance (only the
  // parsed fields; nothing is recorded without Finance's tap)
  if (ev.type === 'message.received' && ev.direction === 'in' && ev.text && !r.duplicate) {
    const { parseEtransferNotice } = await import('@/features/money/etransfer-notice');
    const n = parseEtransferNotice('', ev.text);
    if (n) await rpc('server_etransfer_receive', { p: { source: 'quo_sms', ref: (ev.quo_id ?? ev.event_id ?? `${ev.at}|${n.amount_cents}`).slice(0, 200), ...n, sent_at: ev.at } as unknown as Json }, SR)
      .catch((e: unknown) => console.error('quo e-Transfer notice', e instanceof Error ? e.message.slice(0, 200) : 'failed'));
  }
  // r36 (2110): a text that came in (once, not a retry) may get the FAQ's answer, after Quo has its 200; never one Quo
  // delivered late (2026-12-04: no AI answer hours or days after the question)
  const asked = ev.type === 'message.received' && ev.direction === 'in' && !!ev.text?.trim() && !!ev.their_number && !r.duplicate && !r.ignored && !isLate(ev.at);
  const followUp = asked ? async () => {
    const { autoReply } = await import('@/server/auto-reply');
    const o = await autoReply('sms', ev.their_number!, ev.text!);
    if (o.send.length) await sendTexts(o.send);
  } : undefined;
  return { status: 200, body: { received: true, duplicate: !!r.duplicate, ignored: r.ignored ?? null }, followUp };
}

interface Budget { ok: boolean; drafts: boolean; summaries: boolean; model?: string }
const SUMMARY_SCHEMA = { type: 'object', properties: { summary: { type: 'string' } }, required: ['summary'] };
const DRAFT_SCHEMA = { type: 'object', properties: { reply: { type: 'string' } }, required: ['reply'] };
const clean = (s: string, max: number) => s.replace(/\s+/g, ' ').replace(/\u2014/g, ',').replace(/\u2013/g, '-').trim().slice(0, max);

/** The usage guard (0080): Workers AI is paused for the day once its included allowance is used (or all AI use of the day
 *  reached the cap). The phone line's own budget (phone_ai_daily_neurons) still applies on top. A guard that cannot be
 *  read does not stop the phone line. */
async function workersAiPaused(): Promise<boolean> {
  try {
    const g = (await rpc('server_usage_gate', { p_service: 'workers_ai' }, SR)) as unknown as { paused?: boolean; used?: number | string; all_cap?: number | string };
    return g.paused === true || (g.all_cap !== undefined && g.used !== undefined && Number(g.used) >= Number(g.all_cap));
  } catch { return false; }
}

/** The five-minute job: booking texts that are due, the AI one-liners of calls Quo did not summarise, and (0190) the
 *  Quo contacts of people who changed. A failure of one part never stops the other. */
export async function runPhoneJob(): Promise<Record<string, unknown>> {
  let texts: Record<string, unknown> = {};
  let failed: unknown = null;
  try { texts = await runTextsJob(); } catch (e) { failed = e; }
  let contacts: Record<string, unknown>;
  try { contacts = { ...(await syncContacts(contactsDb, contactsBook())) }; } catch (e) { contacts = { ok: false, error: e instanceof Error ? e.message.slice(0, 200) : 'failed' }; }
  // r35 part C (1506): one AI reading of a lead's or renter's words, within the free allowance (never fails the job)
  let intent: Record<string, unknown>;
  try { const { runIntentAi } = await import('@/server/intent-ai'); intent = await runIntentAi(); } catch (e) { intent = { error: e instanceof Error ? e.message.slice(0, 200) : 'failed' }; }
  // 1880: the site's recorded calls to text (background tier, free allowance only; never fails the job)
  let calls: Record<string, unknown>;
  try { const { runCallTranscripts } = await import('@/server/twilio-call'); calls = await runCallTranscripts(); } catch (e) { calls = { error: e instanceof Error ? e.message.slice(0, 200) : 'failed' }; }
  // r48 (2995): the last 60 days' calls missing their recording, transcript or summary, a few each run (never fails the job)
  let backfill: Record<string, unknown>;
  try { const { runCallBackfill } = await import('@/server/twilio-call'); backfill = await runCallBackfill(); } catch (e) { backfill = { error: e instanceof Error ? e.message.slice(0, 200) : 'failed' }; }
  // REQ-707: is Quo's webhook to this site on and getting through? (a failure of this check never fails the job)
  let webhook: Record<string, unknown>;
  try { webhook = await checkQuoWebhook(); } catch (e) { webhook = { error: e instanceof Error ? e.message.slice(0, 200) : 'failed' }; }
  if (failed) throw failed;
  return { ...texts, contacts, intent, calls, backfill, webhook };
}

/** REQ-707 (Dec 4): Quo turned our webhook off on Dec 2 after five days of refused deliveries and nobody knew. Every run asks
 *  Quo for the webhook and its last hour of deliveries and tells the database (migration 5950): a problem opens the site check
 *  "Quo calls and texts webhook" (a To do and the Admin alert email), a good answer closes it. When Quo itself cannot be
 *  asked (no key, Quo down) nothing is reported either way. */
export async function checkQuoWebhook(): Promise<Record<string, unknown>> {
  const q = quoAccount();
  if (!q) return { skipped: 'no Quo key' };
  const o = { key: q.key, base: q.base };
  const hook = findOurWebhook(await listWebhooks(o), q.appUrl);
  const since = new Date(Date.now() - WINDOW_MINUTES * 60_000).toISOString();
  const verdict = judgeWebhook(hook, hook?.status === 'enabled' ? await listDeliveries(o, hook.id, since) : null);
  await rpc('server_quo_webhook_state', { p: verdict as unknown as Json }, SR);
  return { ok: verdict.ok, status: hook?.status ?? 'missing' };
}

/** Quo contacts (0190): the database's side of the sync (src/features/phone/quo-contacts.ts). */
const contactsDb: SyncDb = {
  due: async (limit) => (await rpc('server_quo_contacts_due', { p_limit: limit }, SR)) as unknown as Due,
  found: (p) => rpc('server_quo_contacts_found', { p: p as unknown as Json }, SR),
  done: (p) => rpc('server_quo_contact_done', { p: p as unknown as Json }, SR),
  run: (p) => rpc('server_quo_contacts_run', { p: p as unknown as Json }, SR)
};

/** r48: the texts only (the server's listen asks for them the moment one is queued; db-listen.ts). */
export const runPhoneTexts = () => runTextsJob();

async function runTextsJob(): Promise<Record<string, unknown>> {
  if (!phoneLine().ready) return { ok: true, skipped: 'QUO_API_KEY is not set' };
  const due = (await rpc('server_phone_due', { p_limit: 20 }, SR)) as unknown as { texts: Send[]; summaries: Array<{ id: string; transcript: PhoneEvent['transcript'] | null }>; ai: Budget; from: string | null };
  const sent = await sendTexts(due.texts, due.from);
  let summaries = 0;
  if (due.summaries.length && due.ai.ok && due.ai.summaries && await workersAiPaused()) due.ai.ok = false;
  for (const s of due.summaries) {
    const text = transcriptText(s.transcript);
    if (!text || !due.ai.ok || !due.ai.summaries) { await rpc('server_phone_summary', { p: { id: s.id, summary: '', ok: false, neurons: 0, error: !text ? 'no transcript' : 'AI allowance used or off' } as unknown as Json }, SR); continue; }
    const t0 = Date.now();
    const gen = await textGenerator(due.ai.model, 20_000);
    const r = await gen.generate<{ summary: string }>({ task: 'phone_summary', maxOutputTokens: 80, temperature: 0.2, schema: SUMMARY_SCHEMA,
      system: 'You summarise phone calls of CarmaCars, a car rental company in Toronto, for its staff. Answer in JSON {"summary": "..."}: one plain sentence of at most 20 words saying what the caller wanted and what was agreed. No names of insurers, no long dashes, nothing that is not in the transcript.',
      prompt: `<transcript>\n${text}\n</transcript>` });
    await rpc('server_phone_summary', { p: { id: s.id, summary: r.ok ? clean(r.data.summary ?? '', 200) : '', ok: r.ok, neurons: r.usage?.neurons ?? 0, error: r.ok ? null : r.message, duration_ms: Date.now() - t0 } as unknown as Json }, SR);
    summaries++;
    due.ai.ok = false; // one model call per run keeps the job light; the rest wait five minutes
  }
  return { ok: true, sent: sent.filter((x) => x.ok).length, failed: sent.filter((x) => !x.ok).length, summaries };
}

type Door = (call: 'admin_do' | 'va_do' | 'field_do', name: string, p: Record<string, unknown>) => Promise<Record<string, unknown>>;
export function staffDoor(userId: string, admin: boolean, aal: 'aal1' | 'aal2' | null): Door {
  return (call, name, p) => door(userId, admin ? 'admin_do' : call, name, p, aal);
}

/** A text from a Text button (r27 consolidation, migration 0500): the database checks the person and the number, queues it
 *  in the person's conversation and refuses an opted-out number; this sends it at once from the CarmaCars number. */
/** r27b: the database call of a Text button gives up after this long (the dialog waits 25 s in all; Quo has 10 s). */
export const COMPOSE_DB_MS = 12_000;
export class SlowServer extends Error { constructor() { super('The server was too slow to confirm the text. It was not sent twice: press Send again and we check first.'); this.name = 'SlowServer'; } }
export function within<T>(p: Promise<T>, ms: number): Promise<T> {
  let id: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<T>((_, no) => { id = setTimeout(() => no(new SlowServer()), ms); })]).finally(() => { if (id !== undefined) clearTimeout(id); });
}
/** Quo's refusals in words a person can act on (the owner's 504 of November 6 hid a Quo 402 behind it on other texts). */
export function quoProblem(error: string | undefined): string {
  const e = error ?? '';
  if (/Quo 402|prepaid credits/i.test(e)) return 'Not sent: the Quo account is out of prepaid credits. Top up Quo (Settings > Billing in Quo), then press Send again.';
  if (/Quo did not answer|Quo 5\d\d|Quo 429/i.test(e)) return 'Not sent: Quo did not answer. Press Send again in a minute (it is not sent twice).';
  return `Not sent: ${e || 'Quo refused it'}`;
}

/** A text from a Text button (r27 consolidation, migration 0500): the database checks the person and the number, queues it
 *  in the person's conversation and refuses an opted-out number; this sends it at once from the CarmaCars number.
 *  r27b (0535): the dialog's key makes it one text however often Send is pressed; the database call is bounded. */
export async function staffCompose(d: Door, call: 'va_do' | 'field_do', p: { number: string; body: string; booking_number?: string; key?: string }): Promise<{ ok: boolean; thread_id?: string; error?: string; note?: string }> {
  const r = (await within(d(call, 'phone_compose', p), COMPOSE_DB_MS)) as { send?: Send; from?: string; thread_id?: string; note?: string; already?: boolean; pending?: boolean; error?: string };
  // 5137: a salesperson's text with a phone number is refused by the database, with the reason
  if (!r.send) return r.already || r.pending ? { ok: true, thread_id: r.thread_id, note: r.note } : { ok: false, error: r.error ?? 'Nothing to send' };
  const [res] = await sendTexts([r.send], r.from);
  return res!.ok ? { ok: true, thread_id: r.thread_id } : { ok: false, thread_id: r.thread_id, error: quoProblem(res!.error) };
}

/** A staff reply: the database checks and queues it (refusing an opted-out number), this sends it at once. */
export async function staffReply(d: Door, id: string, body: string): Promise<{ ok: boolean; error?: string }> {
  const r = (await d('va_do', 'phone_reply', { id, body })) as { send?: Send; from?: string; error?: string };
  if (!r.send) return { ok: false, error: r.error ?? 'Nothing to send' };
  const [res] = await sendTexts([r.send], r.from);
  return res!.ok ? { ok: true } : { ok: false, error: quoProblem(res!.error) };
}

/** A suggested reply (never sent): from the conversation, the booking and the site's facts. */
export async function staffDraft(d: Door, id: string): Promise<{ ok: boolean; draft?: string; error?: string }> {
  const c = (await d('va_do', 'phone_draft', { id })) as { ai: Budget; who: string; booking: Record<string, unknown> | null; site: Record<string, unknown>; messages: Array<Record<string, unknown>> };
  if (!c.ai.ok || await workersAiPaused()) return { ok: false, error: 'The AI allowance for today is used. Write the reply yourself.' };
  const t0 = Date.now();
  const gen = await textGenerator(c.ai.model, 20_000);
  const r = await gen.generate<{ reply: string }>({ task: 'phone_draft', maxOutputTokens: 160, temperature: 0.3, schema: DRAFT_SCHEMA,
    system: 'You draft text message replies for CarmaCars staff (car rental, Toronto). Answer in JSON {"reply": "..."}: one short, friendly text under 300 characters, signed "CarmaCars". Use only the facts given. Never quote a price, promise a car, a discount or a refund, or mention insurance or coverage; if they ask for any of that, say a team member will confirm. No long dashes. A person reviews and sends it.',
    prompt: `<who>${c.who}</who>\n<site>${JSON.stringify(c.site)}</site>\n<booking>${JSON.stringify(c.booking)}</booking>\n<conversation>\n${c.messages.map((m) => `${m.from === 'customer' ? 'Customer' : 'CarmaCars'} (${String(m.at)}): ${String(m.text ?? '')}`).join('\n')}\n</conversation>` });
  await rpc('server_phone_ai_log', { p: { purpose: 'phone_draft', ok: r.ok, neurons: r.usage?.neurons ?? 0, error: r.ok ? null : r.message, duration_ms: Date.now() - t0 } as unknown as Json }, SR);
  if (!r.ok || !r.data.reply) return { ok: false, error: 'No suggestion this time. Write the reply yourself.' };
  let draft = clean(r.data.reply, 480);
  if (/insurance|coverage|\$\s?\d/i.test(draft)) return { ok: false, error: 'The suggestion mentioned prices or coverage, so it was dropped. Write the reply yourself.' };
  if (!/CarmaCars/.test(draft)) draft = `${draft} CarmaCars`;
  return { ok: true, draft };
}
