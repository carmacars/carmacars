#!/usr/bin/env node
// REQ-1042: posts release updates to the "CarmaCars Team" WhatsApp group from the server, with no laptop or browser open.
// It is one more linked device on the CarmaCars WhatsApp Business number (like web.whatsapp.com), kept by the library
// @whiskeysockets/baileys. It only SENDS: it never reads chats, never replies, never touches another group.
//
// The deploy (scripts/deploy/wa-relay.sh announce) drops one JSON file per update into STATE/outbox; this service sends each
// one to the group and moves it to STATE/sent (or STATE/failed after 5 tries). STATE/status.json says what it is doing
// (waiting_for_link, connected, group_missing, logged_out) for `wa-relay.sh status`.
//
// Linking (once): `wa-relay.sh pair` writes the number to STATE/pair-phone and restarts this service, which asks WhatsApp for an 8-letter
// pairing code, which the owner types under WhatsApp Business > Linked devices > Link with phone number. The session then
// lives in STATE/auth; a restart or a deploy does not ask again.
//
// Pace: one message every 8 to 20 seconds, at most MAX_PER_HOUR an hour, nothing sent before the group is found by its
// exact name. A logged-out session stops everything and says so (no reconnect loop against WhatsApp).
import { readdir, readFile, writeFile, rename, mkdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import pino from 'pino';
import makeWASocket, { useMultiFileAuthState, fetchLatestBaileysVersion, DisconnectReason } from '@whiskeysockets/baileys';

const STATE = process.env.WA_STATE_DIR ?? '/var/lib/carmacars-wa';
const GROUP = (process.env.WA_GROUP_NAME ?? 'CarmaCars Team').trim();
const MAX_PER_HOUR = Number(process.env.WA_MAX_PER_HOUR ?? 12);
const MAX_TRIES = 5;
const log = (...a) => console.log(new Date().toISOString(), ...a);
const dirs = { outbox: join(STATE, 'outbox'), sent: join(STATE, 'sent'), failed: join(STATE, 'failed'), auth: join(STATE, 'auth') };

let sock = null, connected = false, groupJid = null, stopped = false;
const sentAt = [];
let status = { state: 'starting' };
const setStatus = async (s) => {
  status = { ...s, at: new Date().toISOString() };
  await writeFile(join(STATE, 'status.json'), JSON.stringify(status) + '\n').catch(() => {});
  log('status', s.state, s.code ? '(code shown in status.json)' : '');
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const phoneOf = async () => (await readFile(join(STATE, 'pair-phone'), 'utf8').catch(() => '')).replace(/\D/g, '');

async function findGroup() {
  const all = await sock.groupFetchAllParticipating();
  const hit = Object.values(all).find((g) => (g.subject ?? '').trim().toLowerCase() === GROUP.toLowerCase());
  groupJid = hit?.id ?? null;
  return groupJid;
}

async function start() {
  const { state, saveCreds } = await useMultiFileAuthState(dirs.auth);
  const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }));
  sock = makeWASocket({ version, auth: state, logger: pino({ level: 'warn' }), printQRInTerminal: false, markOnlineOnConnect: false, syncFullHistory: false, browser: ['CarmaCars server', 'Chrome', '1.0'] });
  sock.ev.on('creds.update', saveCreds);
  let asked = false;
  sock.ev.on('connection.update', async (u) => {
    const { connection, lastDisconnect, qr } = u;
    if (qr && !state.creds.registered && !asked) {
      const phone = await phoneOf();
      if (!phone) { await setStatus({ state: 'waiting_for_link', note: 'run wa-relay.sh pair' }); return; }
      asked = true;
      try { await setStatus({ state: 'waiting_for_link', code: await sock.requestPairingCode(phone) }); }
      catch (e) { asked = false; await setStatus({ state: 'waiting_for_link', note: `code not made: ${e.message}` }); }
    }
    if (connection === 'open') {
      connected = true; await rm(join(STATE, 'pair-phone'), { force: true });
      const g = await findGroup().catch(() => null);
      await setStatus(g ? { state: 'connected', group: GROUP } : { state: 'group_missing', note: `the linked number is not in a group named "${GROUP}"` });
    }
    if (connection === 'close') {
      connected = false; groupJid = null;
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code === DisconnectReason.loggedOut) {
        await rm(dirs.auth, { recursive: true, force: true });
        await setStatus({ state: 'logged_out', note: 'the number was unlinked in WhatsApp; run wa-relay.sh pair' });
        await sleep(30_000); // keep the service alive; a new pair-phone file starts a fresh link below
        return void start().catch((e) => log('restart failed', e.message));
      }
      await sleep(code === DisconnectReason.restartRequired ? 0 : 5000);
      if (!stopped) void start().catch((e) => log('restart failed', e.message));
    }
  });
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

async function loop() {
  for (;;) {
    await sleep(15_000);
    try {
      if (!connected) continue;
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
process.on('SIGTERM', () => { stopped = true; process.exit(0); });
await start();
void loop();
