import 'server-only';
import { isAutomated } from '@/features/phone/automated';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { door } from '@/server/door';
import { contactsBook, phoneLine, quoAccount, webhookSecrets } from '@/integrations/phone';
import { listDeliveries, listWebhooks } from '@/features/phone/quo-api';
import { WINDOW_MINUTES, findOurWebhook, judgeWebhook } from '@/features/phone/webhook-health';
import { sendWhatsapp, type WhatsAppEvent } from '@/integrations/whatsapp';
import { env } from '@/lib/env';
import { syncContacts, type Due, type SyncDb } from '@/features/phone/quo-contacts';
import { draftReply, summarizeCall } from '@/features/phone/rules';
import { isLate, parseQuoEvent, transcriptText, verifyQuoSignature, type PhoneEvent } from '@/features/phone/webhook';

// The business phone line (migration 0085): what the Worker does with Quo. The database decides (matching, the
// missed-call rule, opt-outs, templates, who may do what); this file verifies deliveries, sends texts through Quo from
// the CarmaCars number and asks the server's own model for drafts and summaries (REQ-732).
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

/** REQ-1555: our number is connected and answers by itself. */
export async function whatsappAnswers(): Promise<boolean> {
  if (!env().TELNYX_API_KEY || !env().TELNYX_PUBLIC_KEY) return false;
  const c = (await rpc('server_meta_messaging', {}, SR)) as unknown as { whatsapp_phone_id: string | null; on: { whatsapp: boolean } } | null;
  return !!c?.whatsapp_phone_id && c.on.whatsapp;
}
/** REQ-1536: the door of one text. A person who wrote on WhatsApp is answered there, and a staff alert tries WhatsApp first; null: by text. */
async function byWhatsapp(r: Send): Promise<{ id: string | null } | null> {
  const key = env().TELNYX_API_KEY;
  if (!key) return null;
  try {
    const d = (await rpc('server_text_door', { p_id: r.id }, SR)) as unknown as { via?: string; template?: string; params?: string[] } | null;
    if (d?.via !== 'whatsapp') return null;
    const cfg = (await rpc('server_meta_messaging', {}, SR)) as unknown as { whatsapp_phone_id: string | null } | null;
    if (!cfg?.whatsapp_phone_id) return null;
    const res = await sendWhatsapp({ key, from: cfg.whatsapp_phone_id, to: r.to, text: r.body, template: d.template, params: d.params });
    if (!res.ok) console.warn(`whatsapp: not sent, it goes as a text (${res.error ?? 'error'})`);
    return res.ok ? { id: res.id ?? null } : null;
  } catch (e) { console.warn(`whatsapp: ${e instanceof Error ? e.message.slice(0, 120) : 'error'}`); return null; }
}

/** Sends texts the database released (status sending) and reports each result back. */
export async function sendTexts(rows: Send[], from?: string | null): Promise<Array<{ id: string; ok: boolean; error?: string }>> {
  const line = phoneLine();
  const sender = from ?? (await ourNumber());
  const out: Array<{ id: string; ok: boolean; error?: string }> = [];
  for (const r of rows) {
    const wa = await byWhatsapp(r);
    if (wa) {
      await rpc('server_phone_sent', { p: { id: r.id, ok: true, quo_id: wa.id, via: 'whatsapp' } as unknown as Json }, SR);
      out.push({ id: r.id, ok: true });
      continue;
    }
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
  return recordPhoneEvent(ev);
}

/** REQ-1536: a WhatsApp message is recorded and answered as a text. answer: the automatic answers are on for WhatsApp. */
export function whatsappPhoneEvent(e: WhatsAppEvent, answer: boolean): Promise<WebhookResult> {
  return recordPhoneEvent({ ...e, via: 'whatsapp', status: e.direction === 'in' ? 'received' : 'delivered', call_id: null, phone_number_id: null, conversation_id: null, user_id: null, error_code: null, media: [],
    answered_at: null, completed_at: null, duration: null, missed: false, recordings: [], summary: [], next_steps: [], transcript: [], voicemail_text: null, voicemail_url: null }, answer);
}

async function recordPhoneEvent(ev: PhoneEvent, answer = true): Promise<WebhookResult> {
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
  const asked = answer && ev.type === 'message.received' && ev.direction === 'in' && !!ev.text?.trim() && !!ev.their_number && !r.duplicate && !r.ignored && !isLate(ev.at)
    && !isAutomated(ev.their_number, ev.text);  // REQ-814: a code or a machine's text gets no AI answer
  const followUp = asked ? async () => {
    const { autoReply, inboundAck } = await import('@/server/auto-reply');
    // REQ-1145: 1. the instant "we got it" text (not when Quo's own line or a person already answered: Quo's lands within
    // seconds, so wait a little); 2. the answer; 3. the team: REQ-1062 makes the lead, the 6780 watch alerts if nothing went out
    if (ev.via !== 'whatsapp') await new Promise((ok) => setTimeout(ok, ACK_WAIT_MS));
    const ack = await inboundAck('sms', ev.their_number!, null, ev.text!);
    if (!ack.answer && !ack.own) return;
    const o = await autoReply('sms', ev.their_number!, ev.text!, { ownOnly: !ack.answer });
    if (o.send.length) await sendTexts(o.send);
  } : ev.voicemail_text?.trim() && !r.duplicate && !r.ignored && !isLate(ev.at) ? async () => {
    // REQ-1357: a voicemail's words arrived: it is answered now, not at the next five-minute run
    const { runMissedCalls } = await import('@/server/missed-calls');
    await runMissedCalls();
  } : undefined;
  return { status: 200, body: { received: true, duplicate: !!r.duplicate, ignored: r.ignored ?? null }, followUp };
}

/** REQ-1145: how long the instant text waits for Quo's own auto-reply to arrive before deciding to send ours. */
const ACK_WAIT_MS = 15_000;

interface Budget { ok: boolean; drafts: boolean; summaries: boolean; model?: string }
const clean = (s: string, max: number) => s.replace(/\s+/g, ' ').replace(/\u2014/g, ',').replace(/\u2013/g, '-').trim().slice(0, max);

/** The five-minute job: booking texts that are due, the AI one-liners of calls Quo did not summarise, and (0190) the
 *  Quo contacts of people who changed. A failure of one part never stops the other. */
export async function runPhoneJob(): Promise<Record<string, unknown>> {
  let texts: Record<string, unknown> = {};
  let failed: unknown = null;
  try { texts = await runPhoneTexts(); } catch (e) { failed = e; }
  let contacts: Record<string, unknown>;
  try { contacts = { ...(await syncContacts(contactsDb, contactsBook())) }; } catch (e) { contacts = { ok: false, error: e instanceof Error ? e.message.slice(0, 200) : 'failed' }; }
  // 1880: the site's recorded calls to text (background tier, free allowance only; never fails the job)
  let calls: Record<string, unknown>;
  try { const { runCallTranscripts } = await import('@/server/twilio-call'); calls = await runCallTranscripts(); } catch (e) { calls = { error: e instanceof Error ? e.message.slice(0, 200) : 'failed' }; }
  // r48 (2995): the last 60 days' calls missing their recording, transcript or summary, a few each run (never fails the job)
  let backfill: Record<string, unknown>;
  try { const { runCallBackfill } = await import('@/server/twilio-call'); backfill = await runCallBackfill(); } catch (e) { backfill = { error: e instanceof Error ? e.message.slice(0, 200) : 'failed' }; }
  // REQ-1229 (7339): answers queued on WhatsApp, Instagram and Messenger, sent through Meta (never fails the job)
  let social: Record<string, unknown>;
  try { const { runSocialOutbox } = await import('@/server/social-outbox'); social = await runSocialOutbox(); } catch (e) { social = { error: e instanceof Error ? e.message.slice(0, 200) : 'failed' }; }
  // REQ-1357: missed calls that are due get their reply, or a person (never fails the job)
  let missed: Record<string, unknown>;
  try { const { runMissedCalls } = await import('@/server/missed-calls'); missed = await runMissedCalls(); } catch (e) { missed = { error: e instanceof Error ? e.message.slice(0, 200) : 'failed' }; }
  // REQ-707: is Quo's webhook to this site on and getting through? (a failure of this check never fails the job)
  let webhook: Record<string, unknown>;
  try { webhook = await checkQuoWebhook(); } catch (e) { webhook = { error: e instanceof Error ? e.message.slice(0, 200) : 'failed' }; }
  if (failed) throw failed;
  return { ...texts, contacts, calls, backfill, webhook, social, missed };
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
export const runPhoneTexts = async () => {
  const texts = await runTextsJob();
  // REQ-691: a new lead's missed call goes out with its text (never fails the texts)
  const lead = await import('@/server/twilio-call').then((m) => m.runLeadFirstCalls()).catch((e: unknown) => ({ error: e instanceof Error ? e.message.slice(0, 200) : 'failed' }));
  return { ...texts, lead };
};

async function runTextsJob(): Promise<Record<string, unknown>> {
  if (!phoneLine().ready) return { ok: true, skipped: 'QUO_API_KEY is not set' };
  const due = (await rpc('server_phone_due', { p_limit: 20 }, SR)) as unknown as { texts: Send[]; summaries: Array<{ id: string; transcript: PhoneEvent['transcript'] | null }>; ai: Budget; from: string | null };
  const sent = await sendTexts(due.texts, due.from);
  let summaries = 0;
  for (const s of due.summaries) {
    const text = transcriptText(s.transcript);
    // REQ-835: plain code (features/phone/rules.ts), no model: every call with a transcript gets its sentence
    const summary = text ? clean(summarizeCall(text), 200) : '';
    await rpc('server_phone_summary', { p: { id: s.id, summary, ok: !!summary, neurons: 0, error: summary ? null : 'no transcript', duration_ms: 0 } as unknown as Json }, SR);
    if (summary) summaries++;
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
  // REQ-835: plain code (features/phone/rules.ts), no model
  const text = draftReply({ who: c.who, booking: c.booking, messages: c.messages });
  if (!text) return { ok: false, error: 'No suggestion this time. Write the reply yourself.' };
  const draft = clean(text, 480);
  return { ok: true, draft };
}
