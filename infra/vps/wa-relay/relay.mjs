#!/usr/bin/env node
// REQ-1042: posts release updates to the "CarmaCars Team" WhatsApp group from the server, with no laptop or browser open.
// It is one more linked device on the CarmaCars WhatsApp Business number (like web.whatsapp.com), kept by the library
// @whiskeysockets/baileys. It mostly SENDS: it reads only the one-to-one messages named below (staff intake, owners to the agents), never a group.
//
// The deploy (scripts/deploy/wa-relay.sh announce) drops one JSON file per update into STATE/outbox; this service sends each
// one to the group and moves it to STATE/sent (or STATE/failed after 5 tries). STATE/status.json says what it is doing
// (waiting_for_link, connected, group_missing, logged_out) for `wa-relay.sh status`.
//
// Linking (once): `wa-relay.sh pair` writes the number to STATE/pair-phone and restarts this service, which asks WhatsApp for an 8-letter
// pairing code, which the owner types under WhatsApp Business > Linked devices > Link with phone number. The session then
// lives in STATE/auth; a restart or a deploy does not ask again.
//
// REQ-890 (staff photos and bug reports): the one thing it reads. A one-to-one message to the CarmaCars number is looked at only
// if it carries a photo, or its text starts with "bug" or "receipt" or names a booking (CC-12345). Nothing else is read, kept
// or forwarded: groups, broadcasts, status posts and every other chat are dropped on the spot. The sender's number is first
// checked against the site (/api/whatsapp-relay/inbound, check=1): only an active staff member's messages go further, their
// photos are downloaded and sent to the site, which attaches them as that person and answers in one short line, sent back
// to them. Photos sent together are one burst and get one answer. Nothing is stored here.
//
// REQ-1215: it also posts requests for a partner's car (01 Motors, Sauga City) to that partner's own WhatsApp group. It asks the
// site for the posts due (GET /api/whatsapp-relay/partner-requests), sends each to the one group with that exact name (none or
// two groups with the name: not sent, the site retries) and tells the site the result. The text holds only the car and the dates.
// REQ-1534: the same list carries the holiday greetings to the owners' groups, marked quiet: nothing is ever read in those groups.
//
// REQ-1218: the role agents and the company's owners (the numbers on the Agent desk's WhatsApp list, kept by the site). A text from
// one of those numbers is sent to the site, which hands it to the agents and answers in one line. The agents' messages to them
// (an item that needs a person, the answer to their request, the day's summary) come from GET /api/whatsapp-relay/agent-messages,
// one message per number, and are sent to that number only. Customers' chats are still never read: the site answers owner:false.
//
// Pace: one message every 8 to 20 seconds, at most MAX_PER_HOUR an hour, nothing sent before the group is found by its
// exact name. A logged-out session stops everything and says so (no reconnect loop against WhatsApp).
import { readdir, readFile, writeFile, rename, mkdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import pino from 'pino';
import { BROWSER, answerFor, halfMade, pairAsk, pairExpired, siteReports } from './compose.mjs';
import makeWASocket, { useMultiFileAuthState, fetchLatestBaileysVersion, DisconnectReason, downloadMediaMessage } from '@whiskeysockets/baileys';

const STATE = process.env.WA_STATE_DIR ?? '/var/lib/carmacars-wa';
const GROUP = (process.env.WA_GROUP_NAME ?? 'CarmaCars Team').trim();
const MAX_PER_HOUR = Number(process.env.WA_MAX_PER_HOUR ?? 12);
const MAX_TRIES = 5;
const SITE = (process.env.WA_SITE_URL ?? 'https://carmacars.ca').replace(/\/$/, '');
const TOKEN = process.env.WA_RELAY_TOKEN ?? '';
const WORTH_FORWARDING = /^\s*(bug|receipt)\b|\bCC[-\s]?\d{3,7}\b/i; // keep in step with web/src/features/whatsapp-intake/parse.ts
const MAX_AGENT_PER_HOUR = Number(process.env.WA_MAX_AGENT_PER_HOUR ?? 30);
const MAX_PHOTO_BYTES = 8 * 1024 * 1024, BURST_MS = 6000, CAPTION_MS = 3 * 60_000, MAX_REPLIES_PER_HOUR = 60;
const log = (...a) => console.log(new Date().toISOString(), ...a);
const dirs = { outbox: join(STATE, 'outbox'), sent: join(STATE, 'sent'), failed: join(STATE, 'failed'), auth: join(STATE, 'auth') };

let sock = null, connected = false, groupJid = null, stopped = false;
const sentAt = [], repliedAt = [];
let status = { state: 'starting' };
const setStatus = async (s) => {
  status = { ...s, at: new Date().toISOString() };
  await writeFile(join(STATE, 'status.json'), JSON.stringify(status) + '\n').catch(() => {});
  log('status', s.state, s.code ? '(code shown in status.json)' : s.note ?? '');
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PAIR_FILE = join(STATE, 'pair-phone');
const UNLINKED_FILE = join(STATE, 'unlinked'); // WhatsApp unlinked the number: kept so a restart still tells the site (REQ-1532)
let fresh = false; // just linked with a new code
const phoneOf = async () => {
  const written = (await stat(PAIR_FILE).catch(() => null))?.mtimeMs;
  if (written && pairExpired(written, Date.now())) await rm(PAIR_FILE, { force: true });
  return pairAsk(await readFile(PAIR_FILE, 'utf8').catch(() => ''));
};

async function findGroup() {
  const all = await sock.groupFetchAllParticipating();
  const hit = Object.values(all).find((g) => (g.subject ?? '').trim().toLowerCase() === GROUP.toLowerCase());
  groupJid = hit?.id ?? null;
  return groupJid;
}

async function start() {
  let { state, saveCreds } = await useMultiFileAuthState(dirs.auth);
  if (halfMade(state.creds)) { // its code ran out: signing in with it is refused and looks like an unlinked number
    await rm(dirs.auth, { recursive: true, force: true });
    ({ state, saveCreds } = await useMultiFileAuthState(dirs.auth));
  }
  const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }));
  sock = makeWASocket({ version, auth: state, logger: pino({ level: 'warn' }), printQRInTerminal: false, markOnlineOnConnect: false, syncFullHistory: false, browser: BROWSER });
  sock.ev.on('creds.update', saveCreds);
  sock.ev.on('messages.upsert', ({ messages, type }) => { if (type === 'notify') for (const m of messages) void onMessage(m).catch((e) => log('message skipped', e.message)); });
  let asked = false;
  sock.ev.on('connection.update', async (u) => {
    const { connection, lastDisconnect, qr } = u;
    if (u.isNewLogin) fresh = true;
    if (qr && !state.creds.registered && !asked) {
      const { phone, byQr } = await phoneOf();
      if (phone && byQr) { await setStatus({ state: 'waiting_for_link', qr }); return; } // a new one every 20 to 60 seconds, no limit on them
      if (!phone) { await setStatus({ state: 'waiting_for_link', note: 'run wa-relay.sh pair' }); return; }
      asked = true;
      try { await setStatus({ state: 'waiting_for_link', code: await sock.requestPairingCode(phone) }); }
      catch (e) {
        // WhatsApp refuses more codes for a while: asking again only makes the wait longer, so this pair request is over
        if (/rate-overlimit|bad-request/i.test(e.message)) await rm(PAIR_FILE, { force: true }); else asked = false;
        await setStatus({ state: 'waiting_for_link', note: `code not made: ${e.message}` });
      }
    }
    if (connection === 'open') {
      const { phone, byQr } = await phoneOf();
      if (byQr && phone !== String(sock.user?.id ?? '').split(/[:@]/)[0]) { // anybody can scan a picture: only the CarmaCars number stays
        await setStatus({ state: 'waiting_for_link', note: 'another WhatsApp number scanned the picture: it was unlinked again' });
        return void sock.logout().catch((e) => log('logout failed', e.message));
      }
      toSite.answer({ linked: true, new_link_at: fresh ? new Date().toISOString() : undefined }); fresh = false; // before connected: the loop tells the site first
      connected = true; await rm(PAIR_FILE, { force: true }); await rm(UNLINKED_FILE, { force: true });
      const g = await findGroup().catch(() => null);
      await setStatus(g ? { state: 'connected', group: GROUP } : { state: 'group_missing', note: `the linked number is not in a group named "${GROUP}"` });
    }
    if (connection === 'close') {
      connected = false; groupJid = null;
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code === DisconnectReason.loggedOut) {
        await rm(dirs.auth, { recursive: true, force: true });
        await setStatus({ state: 'logged_out', note: 'the number was unlinked in WhatsApp; run wa-relay.sh pair' });
        await writeFile(UNLINKED_FILE, '').catch(() => {});
        toSite.answer({ linked: false }); // an Admin gets a To do (REQ-1532); the loop below tells the site
        await sleep(30_000); // keep the service alive; a new pair-phone file starts a fresh link below
        return void start().catch((e) => log('restart failed', e.message));
      }
      await sleep(code === DisconnectReason.restartRequired ? 0 : 5000);
      if (!stopped) void start().catch((e) => log('restart failed', e.message));
    }
  });
}


// ---- REQ-890: staff photos and bug reports -------------------------------------------------------------------------------------
const staffCache = new Map(); // phone -> { staff, owner, at }
const bursts = new Map();     // phone -> { jid, text, files, ids, timer }
const lastCaption = new Map(); // phone -> { text, at }: "CC-12345 in" sent first, the photos right after

async function site(fields, files = []) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  files.forEach((b, i) => form.append('file', new Blob([b], { type: 'image/jpeg' }), `photo-${i}.jpg`));
  const r = await fetch(`${SITE}/api/whatsapp-relay/inbound`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}` }, body: form, signal: AbortSignal.timeout(120_000) });
  if (!r.ok) throw new Error(`site answered ${r.status}`);
  return r.json();
}
async function whoIs(phone) {
  const c = staffCache.get(phone);
  if (c && Date.now() - c.at < 300_000) return c;
  const r = await site({ from: phone, message_id: 'check', check: '1' });
  const who = { staff: !!r.staff, owner: !!r.owner, at: Date.now() };
  staffCache.set(phone, who);
  return who;
}

async function phoneOfSender(m) {
  const jid = m.key.remoteJid ?? '';
  let pn = jid.endsWith('@s.whatsapp.net') ? jid : (m.key.remoteJidAlt ?? null);
  if (!pn && jid.endsWith('@lid')) pn = await sock.signalRepository?.lidMapping?.getPNForLID?.(jid).catch(() => null) ?? null;
  return pn && pn.endsWith('@s.whatsapp.net') ? pn.split('@')[0].split(':')[0] : null;
}

async function onMessage(m) {
  if (!TOKEN || !m.message || m.key.fromMe) return;
  const jid = m.key.remoteJid ?? '';
  if (jid.endsWith('@g.us')) return void await partnerAnswer(m, jid);
  if (!jid.endsWith('@s.whatsapp.net') && !jid.endsWith('@lid')) return; // other groups, broadcasts, status, channels: never read
  const msg = m.message;
  const text = msg.conversation ?? msg.extendedTextMessage?.text ?? msg.imageMessage?.caption ?? msg.documentMessage?.caption ?? '';
  const image = !!msg.imageMessage || (msg.documentMessage?.mimetype ?? '').startsWith('image/');
  const intake = image || WORTH_FORWARDING.test(text);
  if (!intake && !text.trim()) return;
  const phone = await phoneOfSender(m);
  if (!phone) return;
  const who = await whoIs(phone);
  // other words: only an owner's go to the site (REQ-1218), and a staff member's number that answers an agent's question (REQ-1555)
  const number = !image && /^\W*\d{1,2}(?!\d)/.test(text);
  if (intake || number ? !(who.staff || who.owner) : !who.owner) return;
  const key = number ? `${phone}:${m.key.id}` : phone; // two numbers in a row are two answers
  const b = bursts.get(key) ?? { jid, phone, text: '', files: [], ids: [], timer: null };
  b.jid = jid;
  if (text.trim()) b.text = text.trim();
  b.ids.push(m.key.id ?? String(Date.now()));
  if (image) {
    const size = Number(msg.imageMessage?.fileLength ?? msg.documentMessage?.fileLength ?? 0);
    if (!size || size <= MAX_PHOTO_BYTES) {
      const buf = await downloadMediaMessage(m, 'buffer', {}, { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage }).catch(() => null);
      if (buf && buf.length <= MAX_PHOTO_BYTES && b.files.length < 20) b.files.push(buf);
    }
  }
  if (b.timer) clearTimeout(b.timer);
  b.timer = setTimeout(() => void flush(key).catch((e) => log('inbound failed', e.message)), BURST_MS);
  bursts.set(key, b);
}

async function flush(key) {
  const b = bursts.get(key); bursts.delete(key);
  if (!b) return;
  const phone = b.phone;
  let text = b.text;
  const last = lastCaption.get(phone);
  if (!text && b.files.length && last && Date.now() - last.at < CAPTION_MS) text = last.text;
  if (b.text && /\bCC[-\s]?\d{3,7}\b/i.test(b.text)) lastCaption.set(phone, { text: b.text, at: Date.now() });
  let r;
  try { r = await site({ from: phone, message_id: b.ids.join(',').slice(0, 190), text }, b.files); }
  catch (e) { log('site did not take the message:', e.message); r = { reply: 'That did not reach the site. Try again in a minute.' }; }
  if (!r.reply || !connected) return;
  while (repliedAt.length && Date.now() - repliedAt[0] > 3_600_000) repliedAt.shift();
  if (repliedAt.length >= MAX_REPLIES_PER_HOUR) return;
  repliedAt.push(Date.now());
  await sock.sendMessage(b.jid, { text: r.reply });
  log('answered a staff message');
}

async function pending() {
  const names = (await readdir(dirs.outbox).catch(() => [])).filter((n) => n.endsWith('.json')).sort();
  return names;
}

async function sendOne(name) {
  const file = join(dirs.outbox, name);
  const job = JSON.parse(await readFile(file, 'utf8'));
  try {
    if (typeof job.text !== 'string' || !job.text.trim()) throw new Error('empty text');
    await sock.sendMessage(groupJid, { text: job.text });
    await writeFile(join(dirs.sent, name), JSON.stringify({ ...job, sent_at: new Date().toISOString() }) + '\n');
    await rm(file);
    sentAt.push(Date.now());
    log('sent', job.id);
  } catch (e) {
    job.tries = (job.tries ?? 0) + 1; job.last_error = String(e.message ?? e).slice(0, 200);
    if (job.tries >= MAX_TRIES) { await writeFile(join(dirs.failed, name), JSON.stringify(job) + '\n'); await rm(file); log('failed for good', job.id, job.last_error); }
    else { await writeFile(file, JSON.stringify(job) + '\n'); log('not sent, will retry', job.id, job.last_error); }
  }
}

// REQ-1532: an answer in a partner's chat. Only while a question of ours is open in that chat, only a reply to it or a short message,
// and only to the site, which decides what it means. Nothing is ever written back from here.
let asked = []; // [{ id, chat, message, answered }]
const toSite = siteReports(async (body) => {
  const r = await fetch(`${SITE}/api/whatsapp-relay/partner-requests`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
  if (!r.ok) log(`the site did not take it: ${r.status}`);
  return r.ok || r.status === 400;
});
async function partnerAnswer(m, jid) {
  const here = asked.filter((q) => q.chat === jid);
  if (!here.length) return;
  const a = answerFor(m.message, here);
  if (!a) return;
  const who = m.key.participantAlt ?? m.key.participant ?? '';
  const pn = who.endsWith('@lid') ? await sock.signalRepository?.lidMapping?.getPNForLID?.(who).catch(() => null) ?? '' : who;
  if (!pn.endsWith('@s.whatsapp.net')) return; // no number: we cannot tell the partner from our own people
  toSite.answer({ answer_to: a.id, from: pn.split('@')[0].split(':')[0], text: a.text, quoted: a.quoted });
  if (await toSite.flush()) log('partner answer passed on');
}

async function partnerPosts() {
  if (!TOKEN) return;
  await toSite.flush();
  const headers = { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' };
  const r = await fetch(`${SITE}/api/whatsapp-relay/partner-requests`, { headers, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`site answered ${r.status}`);
  const { posts, open } = await r.json();
  asked = Array.isArray(open) ? open : [];
  if (!Array.isArray(posts) || !posts.length) return;
  const groups = Object.values(await sock.groupFetchAllParticipating());
  for (const p of posts) {
    if (toSite.unheard(p.id)) continue; // it went out, the site does not know yet
    while (sentAt.length && Date.now() - sentAt[0] > 3_600_000) sentAt.shift();
    if (sentAt.length >= MAX_PER_HOUR) { log('hourly limit reached, the partner posts wait'); break; }
    const hits = groups.filter((g) => (g.subject ?? '').trim().toLowerCase() === String(p.group).trim().toLowerCase());
    let ok = false, error = '', message;
    if (hits.length !== 1) error = hits.length ? 'more than one group has that name' : 'the linked number is in no group with that name';
    else { try { const s = await sock.sendMessage(hits[0].id, { text: p.text }); message = s?.key?.id; ok = true; sentAt.push(Date.now()); } catch (e) { error = String(e.message ?? e); } }
    if (ok && !p.quiet) asked.push({ id: p.id, chat: hits[0].id, message }); // they can answer within seconds
    toSite.report({ id: p.id, ok, error, chat: hits.length === 1 ? hits[0].id : undefined, message });
    await toSite.flush();
    log(ok ? 'partner post sent' : `partner post not sent: ${error}`);
    if (ok) await sleep(8000 + Math.random() * 12000);
  }
}

// REQ-1218: the agents' messages to the owners, one per number
const agentSentAt = [];
async function agentMessages() {
  if (!TOKEN || !(await toSite.flush())) return; // a new link first ends what was written before it
  const headers = { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' };
  const r = await fetch(`${SITE}/api/whatsapp-relay/agent-messages`, { headers, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`site answered ${r.status}`);
  const { messages } = await r.json();
  if (!Array.isArray(messages)) return;
  for (const m of messages) {
    while (agentSentAt.length && Date.now() - agentSentAt[0] > 3_600_000) agentSentAt.shift();
    if (agentSentAt.length >= MAX_AGENT_PER_HOUR) { log('agent message limit reached, the rest waits'); break; }
    const to = String(m.to ?? '').replace(/\D/g, '');
    let ok = false, error = '';
    if (to.length < 10 || typeof m.text !== 'string' || !m.text.trim()) error = 'bad message';
    else { try { await sock.sendMessage(`${to}@s.whatsapp.net`, { text: m.text }); ok = true; agentSentAt.push(Date.now()); } catch (e) { error = String(e.message ?? e); } }
    // tell the site, 3 tries: until it knows, the text is held 5 minutes, then sent again
    for (let i = 0; i < 3; i++) {
      const done = await fetch(`${SITE}/api/whatsapp-relay/agent-messages`, { method: 'POST', headers, body: JSON.stringify({ ids: m.ids, ok, error }), signal: AbortSignal.timeout(30_000) })
        .then((x) => x.ok, (e) => { log('the site was not told', e.message); return false; });
      if (done) break;
      await sleep(5000 * (i + 1));
    }
    log(ok ? 'agent message sent' : `agent message not sent: ${error}`);
    if (ok) await sleep(8000 + Math.random() * 12000);
  }
}

async function loop() {
  for (;;) {
    await sleep(15_000);
    try {
      if (!connected) { if (TOKEN) await toSite.flush(); continue; }
      await partnerPosts().catch((e) => log('partner posts', e.message));
      await agentMessages().catch((e) => log('agent messages', e.message));
      if (!groupJid && !(await findGroup().catch(() => null))) continue;
      const names = await pending();
      for (const name of names) {
        while (sentAt.length && Date.now() - sentAt[0] > 3_600_000) sentAt.shift();
        if (sentAt.length >= MAX_PER_HOUR) { log('hourly limit reached, the rest waits'); break; }
        await sendOne(name);
        await sleep(8000 + Math.random() * 12000);
      }
    } catch (e) { log('loop error', e.message); }
  }
}

for (const d of Object.values(dirs)) await mkdir(d, { recursive: true });
await stat(STATE);
if (await stat(UNLINKED_FILE).catch(() => null)) toSite.answer({ linked: false });
process.on('SIGTERM', () => { stopped = true; process.exit(0); });
await start();
void loop();
