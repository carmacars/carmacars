import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLate, parseQuoEvent, signQuo, signQuoLegacy, transcriptText, verifyQuoSignature, EVENTS } from './webhook.ts';
import { SAMPLES, OUR, THEM } from './samples.ts';
import { ensureWebhook, listNumbers, sendText, QuoError } from './quo-api.ts';
import { sendSocialOutbox, type SocialRow } from '../../server/social-outbox-send.ts';
import { readWhatsapp, sendWhatsapp, verifyWhatsapp } from '../../integrations/whatsapp.ts';
import { linkedPhoneTakes } from '../whatsapp-intake/parse.ts';

// Quo (migration 0085): signatures, the sample payloads of Quo's documentation and the API client.
const SECRET = 'whsec_' + Buffer.from('a test signing secret of 32 bytes!').toString('base64');
const hdr = (h: Record<string, string>) => (n: string) => h[n.toLowerCase()] ?? null;

test('signature (current scheme): a signed delivery passes, a changed body, another key, an old timestamp or no header fail', async () => {
  const raw = JSON.stringify(SAMPLES.messageReceived);
  const now = 1_800_000_000;
  const h = await signQuo(raw, SECRET, 'msg_1', now);
  assert.deepEqual(await verifyQuoSignature(raw, hdr(h), [SECRET], now), { ok: true, scheme: 'current', id: 'msg_1' });
  assert.equal((await verifyQuoSignature(raw + ' ', hdr(h), [SECRET], now)).ok, false);
  assert.equal((await verifyQuoSignature(raw, hdr(h), ['whsec_' + Buffer.from('another key entirely, 32 bytes!!').toString('base64')], now)).ok, false);
  assert.equal((await verifyQuoSignature(raw, hdr(h), [SECRET], now + 301)).reason, 'timestamp');
  assert.equal((await verifyQuoSignature(raw, hdr({}), [SECRET], now)).reason, 'no signature header');
  assert.equal((await verifyQuoSignature(raw, hdr(h), [undefined, ''], now)).reason, 'no secret');
  // several signatures (a rotation): any v1 entry may match; the previous key is accepted too
  const two = { ...h, 'webhook-signature': `v1,AAAA ${h['webhook-signature']}` };
  assert.equal((await verifyQuoSignature(raw, hdr(two), ['whsec_' + Buffer.from('old key').toString('base64'), SECRET], now)).ok, true);
});

test('signature (legacy openphone-signature): hmac;1;<ms>;<base64> over "<ms>.<body>"', async () => {
  const raw = JSON.stringify(SAMPLES.legacyMessage);
  const secret = Buffer.from('legacy signing secret').toString('base64');
  const ms = 1_800_000_000_000;
  const h = await signQuoLegacy(raw, secret, ms);
  assert.match(h['openphone-signature']!, /^hmac;1;1800000000000;[A-Za-z0-9+/=]+$/);
  assert.equal((await verifyQuoSignature(raw, hdr(h), [secret], ms / 1000)).scheme, 'legacy');
  assert.equal((await verifyQuoSignature('{}', hdr(h), [secret], ms / 1000)).ok, false);
});

test('payloads: a text received and delivered (who, direction, text, ids)', () => {
  const r = parseQuoEvent(SAMPLES.messageReceived, 'wh_1', OUR)!;
  assert.equal(r.event_id, 'wh_1');
  assert.deepEqual([r.type, r.quo_id, r.direction, r.their_number, r.text, r.status, r.phone_number_id, r.conversation_id], ['message.received', 'AC-message', 'in', THEM, 'hello', 'received', 'PN123', 'CN123']);
  const d = parseQuoEvent(SAMPLES.messageDelivered, null, OUR)!;
  assert.deepEqual([d.event_id, d.direction, d.their_number, d.status], ['EV2', 'out', THEM, 'delivered']);
  const f = parseQuoEvent(SAMPLES.messageFailed, null, OUR)!;
  assert.deepEqual([f.status, f.error_code, f.their_number], ['failed', '30006', THEM]);
});

test('payloads: calls (ringing, answered and completed, missed, recording, summary, transcript, voicemail)', () => {
  const ring = parseQuoEvent(SAMPLES.callRinging, null, OUR)!;
  assert.deepEqual([ring.quo_id, ring.direction, ring.their_number, ring.missed], ['AC-call', 'in', THEM, false]);
  const done = parseQuoEvent(SAMPLES.callCompleted, null, OUR)!;
  assert.deepEqual([done.status, done.duration, done.answered_at, done.missed], ['answered', 55, '2026-04-13T12:00:00.000Z', false]);
  // Quo sends some durations with decimals: whole seconds for the database (an integer column)
  const frac = parseQuoEvent(JSON.parse(JSON.stringify(SAMPLES.callCompleted).replace('"duration":55', '"duration":54.678912')), null, OUR)!;
  assert.equal(frac.duration, 55);
  const miss = parseQuoEvent(SAMPLES.callMissed, null, OUR)!;
  assert.deepEqual([miss.quo_id, miss.direction, miss.missed, miss.status], ['AC-call-missed', null, true, 'missed']);
  const rec = parseQuoEvent(SAMPLES.callRecording, null, OUR)!;
  assert.equal(rec.recordings[0]!.url, 'https://recordings.example.com/REabc123.mp3');
  const sum = parseQuoEvent(SAMPLES.callSummary, null, OUR)!;
  assert.deepEqual([sum.quo_id, sum.summary, sum.next_steps], ['AC-call', ['Customer asked for pricing details.'], ['Send follow-up email.']]);
  const tr = parseQuoEvent(SAMPLES.callTranscript, null, OUR)!;
  assert.equal(tr.quo_id, 'AC-call');
  assert.deepEqual(tr.transcript.map((x) => x.who), ['us', 'them']);
  // REQ-1462: neither says who called, so neither may turn a call we made into one they made
  assert.deepEqual([tr.direction, sum.direction, tr.their_number, tr.missed], [null, null, THEM, false]);
  assert.equal(transcriptText(tr.transcript), 'CarmaCars: Thanks for calling, how can I help?\nCaller: Hi, I wanted to ask about pricing.');
  const vm = parseQuoEvent(SAMPLES.callVoicemail, null, OUR)!;
  assert.deepEqual([vm.quo_id, vm.voicemail_text?.slice(0, 10), vm.voicemail_url, vm.their_number], ['AC-call-missed', 'Hi, leavin', 'https://recordings.example.com/VM123.mp3', THEM]);
});

test('payloads: no recording on the line (the owner\'s choice): a completed call without recordings, summary or transcript reads cleanly', () => {
  const done = parseQuoEvent(SAMPLES.callCompleted, null, OUR)!;
  assert.deepEqual([done.recordings, done.summary, done.transcript, done.voicemail_text], [[], [], [], null]);
});

test('payloads: legacy shapes (data.object) and junk', () => {
  const m = parseQuoEvent(SAMPLES.legacyMessage, null, OUR)!;
  assert.deepEqual([m.event_id, m.direction, m.their_number, m.text], ['EVL1', 'in', THEM, 'Is the Civic free this weekend?']);
  const c = parseQuoEvent(SAMPLES.legacyCallNoAnswer, null, OUR)!;
  assert.deepEqual([c.missed, c.their_number, c.voicemail_url], [true, THEM, 'https://example.com/vm.mp3']);
  assert.equal(parseQuoEvent({ nothing: true }), null);
  assert.equal(parseQuoEvent('x'), null);
  assert.ok(EVENTS.includes('call.missed') && EVENTS.includes('message.received') && EVENTS.length === 13);
});

test('API client: sending a text (the key as it is, from our number, one recipient) and its errors', async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const ok: typeof fetch = async (url, init) => { calls.push({ url: String(url), init: init! }); return new Response(JSON.stringify({ data: { id: 'AC1', status: 'sent', conversationId: 'CN1' } }), { status: 202 }); };
  const r = await sendText({ key: 'k-123', fetch: ok }, { from: '+12893125991', to: THEM, content: ' Hi CarmaCars ' });
  assert.deepEqual(r, { id: 'AC1', status: 'sent', conversationId: 'CN1' });
  assert.equal(calls[0]!.url, 'https://api.openphone.com/v1/messages');
  assert.equal((calls[0]!.init.headers as Record<string, string>).authorization, 'k-123');
  assert.deepEqual(JSON.parse(String(calls[0]!.init.body)), { content: 'Hi CarmaCars', from: '+12893125991', to: [THEM] });
  const bad: typeof fetch = async () => new Response(JSON.stringify({ message: 'A2P Registration Not Approved', code: '0206400', status: 400 }), { status: 400 });
  await assert.rejects(sendText({ key: 'k', fetch: bad }, { from: OUR, to: THEM, content: 'x' }), (e: QuoError) => e.permanent && /A2P/.test(e.message));
  const busy: typeof fetch = async () => new Response('{}', { status: 429 });
  await assert.rejects(sendText({ key: 'k', fetch: busy }, { from: OUR, to: THEM, content: 'x' }), (e: QuoError) => !e.permanent);
  const nums: typeof fetch = async () => new Response(JSON.stringify({ data: [{ id: 'PNlohw5LLP', number: '+12893125991', name: 'Primary', users: [] }] }));
  assert.deepEqual(await listNumbers({ key: 'k', fetch: nums }), [{ id: 'PNlohw5LLP', number: '+12893125991', name: 'Primary' }]);
});

test('API client: the webhook is set up once (created, then kept; a missing key is rotated, never a second webhook)', async () => {
  const hooks: Array<{ id: string; url: string; events: string[]; resourceIds: string[]; status: string; label: string | null }> = [];
  const seen: string[] = [];
  const f: typeof fetch = async (url, init) => {
    const u = new URL(String(url)); const m = init?.method ?? 'GET';
    seen.push(`${m} ${u.pathname} ${(init?.headers as Record<string, string>)['quo-api-version'] ?? ''}`);
    if (m === 'GET') return new Response(JSON.stringify({ data: hooks }));
    if (m === 'POST' && u.pathname === '/webhooks') { const b = JSON.parse(String(init!.body)); const w = { id: '1', ...b }; hooks.push(w); return new Response(JSON.stringify({ data: { ...w, key: 'whsec_new' } }), { status: 201 }); }
    if (m === 'POST' && u.pathname.endsWith('/rotate')) return new Response(JSON.stringify({ data: { key: 'whsec_rotated' } }));
    if (m === 'PATCH') { Object.assign(hooks[0]!, JSON.parse(String(init!.body))); return new Response(JSON.stringify({ data: hooks[0] })); }
    return new Response('{}', { status: 404 });
  };
  const p = { url: 'https://carmacars.ca/api/webhooks/quo', events: EVENTS, resourceIds: ['PNlohw5LLP'], label: 'CarmaCars platform' };
  assert.deepEqual(await ensureWebhook({ key: 'k', fetch: f }, { ...p, haveKey: false }), { id: '1', action: 'created', key: 'whsec_new' });
  assert.deepEqual(await ensureWebhook({ key: 'k', fetch: f }, { ...p, haveKey: true }), { id: '1', action: 'kept', key: null });
  assert.deepEqual(await ensureWebhook({ key: 'k', fetch: f }, { ...p, events: ['call.missed'], haveKey: true }), { id: '1', action: 'updated', key: null });
  assert.deepEqual(await ensureWebhook({ key: 'k', fetch: f }, { ...p, haveKey: false }), { id: '1', action: 'rotated', key: 'whsec_rotated' });
  assert.equal(hooks.length, 1);
  assert.ok(seen.every((s) => s.endsWith('2026-03-30')));
});

test('a delivery more than 30 minutes after the event is late (no AI auto-reply to an old text)', () => {
  const now = Date.parse('2026-12-04T15:00:00Z');
  assert.equal(isLate('2026-12-04T14:45:00Z', now), false);
  assert.equal(isLate('2026-12-04T14:29:00Z', now), true);
  assert.equal(isLate('2026-12-02T10:00:00Z', now), true);
  assert.equal(isLate(null, now), false);
  assert.equal(isLate('not a time', now), false);
});

// REQ-1229: an agent's answer on WhatsApp, Instagram or Messenger goes out through Meta, and every row is recorded
const socialRows: SocialRow[] = [
  { id: 'a', channel: 'whatsapp', to: '14165550100', body: 'Yes, the Civic is free.' },
  { id: 'b', channel: 'instagram', to: 'ig-1', body: 'Send us your dates.' },
];

test('each row is sent with the right token and its result recorded', async () => {
  const done: unknown[][] = [];
  const sent: Record<string, unknown>[] = [];
  const r = await sendSocialOutbox({
    claim: async () => socialRows,
    cfg: async () => ({ graph_version: 'v21.0', page_token: 'pt', whatsapp_phone_id: 'pid' }),
    done: async (...a) => { done.push(a); },
    whatsapp: async (o) => { sent.push(o); return { ok: true }; },
    meta: async (o) => { sent.push(o); return { ok: false, error: 'Meta 400: window closed' }; },
  });
  assert.deepEqual(r, { sent: 1, failed: 1 });
  const [wa, ig] = sent as [Record<string, unknown>, Record<string, unknown>];
  assert.equal(wa.from, 'pid');
  assert.equal(wa.to, '14165550100');
  assert.equal(ig.pageToken, 'pt');
  assert.deepEqual(done, [['a', true, null], ['b', false, 'Meta 400: window closed']]);
});

// REQ-1500: a follow-up by WhatsApp is a template Meta approved, never a free text
test('a WhatsApp follow-up goes out as its template, from our number', async () => {
  const sent: string[] = [];
  const fake = (async (_u: string, init: RequestInit) => { sent.push(String(init.body)); return Response.json({ data: { id: 'x1' } }); }) as unknown as typeof fetch;
  const r = await sendWhatsapp({ key: 'k', from: '12895550100', to: '14165550100', text: 'Hi Sam', template: 'carmacars_offer_open', params: ['Sam', 'Civic'] }, fake);
  const b = JSON.parse(sent[0]!) as { from: string; to: string; whatsapp_message: { type: string; template: { name: string; components: { parameters: { text: string }[] }[] } } };
  assert.deepEqual([r.id, b.from, b.to, b.whatsapp_message.type, b.whatsapp_message.template.name, b.whatsapp_message.template.components[0]!.parameters.map((p) => p.text)],
    ['x1', '+12895550100', '+14165550100', 'template', 'carmacars_offer_open', ['Sam', 'Civic']]);
  assert.equal((await sendWhatsapp({ key: null, from: '12895550100', to: '14165550100', text: 'x' }, fake)).ok, false);
});

// REQ-1536: a WhatsApp delivery becomes an event of the phone line; groups and reactions never do
test('WhatsApp: a signed delivery is read as a message, an answer typed on the phone or a delivery report', async () => {
  const US = '+12895550100', HIM = '+14165550100';
  const got = (body: object, more: object = {}) => readWhatsapp({ data: { event_type: 'message.received', payload: { id: 'p', type: 'WHATSAPP', from: { phone_number: HIM }, to: [{ phone_number: US }], body, ...more } } });
  const q = got({ foreign_id: 'm1', timestamp: '1798800000', type: 'text', text: { body: 'Is the Civic free?' } });
  assert.deepEqual([q?.ours, q?.event?.type, q?.event?.quo_id, q?.event?.their_number, q?.event?.text], [US, 'message.received', 'm1', HIM, 'Is the Civic free?']);
  const pic = got({ foreign_id: 'm2', type: 'image', image: { id: 'f', caption: 'my licence' } });
  assert.deepEqual([pic?.event?.text, pic?.file?.mediaId, pic?.picture], ['(picture) my licence', 'f', true]);
  // REQ-1555: the linked phone and Telnyx both see a private chat, and for every message exactly one of them answers staff
  const words: [string, boolean, boolean][] = [['CC-12345 in', true, true], ['', true, true], ['bug the page is blank', false, true], ['receipt', true, true], ['214.50 hst 24.68 brakes', true, false], ['Who picks up the Civic?', false, false],
    ['CC-12345 check-out photos', false, true], ['Tell the renter of CC-12345 the car is in', false, false], ['is CC 4219 back?', false, false]];
  assert.deepEqual(words.map(([w, p]) => linkedPhoneTakes(w, p)), words.map((w) => w[2]));
  assert.equal(got({ foreign_id: 'm3', type: 'reaction', reaction: { emoji: 'ok' } }), null);
  assert.equal(got({ foreign_id: 'm4', group_id: 'g', type: 'text', text: { body: 'in a group' } }), null);
  assert.equal(got({ foreign_id: 'm5', from_user_id: 'CA.1', type: 'text', text: { body: 'number hidden' } }, { from: {} })?.event?.their_number, null);
  const echo = readWhatsapp({ data: { event_type: 'message.echo', payload: { id: 'p', type: 'WHATSAPP', from: { phone_number: US }, to: HIM, body: { foreign_id: 'e1', type: 'text', text: { body: 'Yes it is' } } } } });
  assert.deepEqual([echo?.ours, echo?.event?.direction, echo?.event?.their_number, echo?.event?.text], [US, 'out', HIM, 'Yes it is']);
  const fate = (event_type: string, status: string) => readWhatsapp({ data: { event_type, payload: { id: 'o1', type: 'WHATSAPP', from: { phone_number: US }, to: [{ phone_number: HIM, status }], errors: [] } } })?.status?.status;
  assert.deepEqual([fate('message.finalized', 'delivered'), fate('message.finalized', 'delivery_failed'), fate('message.read', 'delivered'), fate('message.sent', 'sent')], ['delivered', 'failed', 'read', undefined]);

  const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const pub = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('base64'), now = 1_800_000_000;
  const sig = Buffer.from(await crypto.subtle.sign({ name: 'Ed25519' }, pair.privateKey, Buffer.from(`${now}|{}`))).toString('base64');
  assert.deepEqual(await Promise.all([verifyWhatsapp('{}', sig, String(now), pub, now), verifyWhatsapp('{ }', sig, String(now), pub, now), verifyWhatsapp('{}', sig, String(now), pub, now + 301), verifyWhatsapp('{}', null, String(now), pub, now)]), [true, false, false, false]);
});

test('Meta not set up: nothing is sent and every row is recorded as failed', async () => {
  const done: unknown[][] = [];
  let calls = 0;
  const r = await sendSocialOutbox({
    claim: async () => socialRows, cfg: async () => null,
    done: async (...a) => { done.push(a); },
    meta: async () => { calls++; return { ok: true }; }, whatsapp: async () => { calls++; return { ok: true }; },
  });
  assert.equal(calls, 0);
  assert.deepEqual(r, { sent: 0, failed: 2 });
  assert.deepEqual(done.map((d) => d[2]), ['Meta is not set up', 'Meta is not set up']);
});

test('an empty queue reads no settings', async () => {
  let cfgCalls = 0;
  const r = await sendSocialOutbox({ claim: async () => [], cfg: async () => { cfgCalls++; return null; }, done: async () => {}, meta: async () => ({ ok: true }), whatsapp: async () => ({ ok: true }) });
  assert.deepEqual(r, { sent: 0, failed: 0 });
  assert.equal(cfgCalls, 0);
});
