#!/usr/bin/env node
// REQ-1217 (Dec 18 2026): the agent's CarmaCars connector as a local stdio MCP server. The Agent SDK's own HTTP MCP client did
// not connect from the server container (AG-1030: "No CarmaCars Admin tools were available"; AG-1031 wrote tool calls as text),
// while the runner's plain fetch to the same /api/mcp worked. This relay speaks MCP over stdio (one JSON-RPC message per line)
// and forwards every request to the site with the agent's key, through that same fetch, with the same retries.
//   env: CARMA_SITE, CARMA_RELAY_KEY (this agent's key), CARMA_RELAY_LOG (optional file for one line per failure)
import { appendFileSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { createInterface } from 'node:readline';

const SITE = (process.env.CARMA_SITE ?? 'https://carmacars.ca').replace(/\/$/, '');
const KEY = process.env.CARMA_RELAY_KEY ?? '';
const LOG = process.env.CARMA_RELAY_LOG ?? '';
const DOWNLOADS = process.env.CARMA_DOWNLOADS ?? '';
const note = (s) => { if (LOG) try { appendFileSync(LOG, `${new Date().toISOString()} ${s}\n`); } catch { /* the log is optional */ } };

/** One request to the site's connector, tried again twice after a dropped connection. Returns the JSON-RPC answer. */
export async function forward(msg, { site = SITE, key = KEY, f = fetch, waits = [3000, 10_000] } = {}) {
  for (let i = 0; ; i++) {
    try {
      const r = await f(`${site}/api/mcp`, {
        method: 'POST', signal: AbortSignal.timeout(120_000),
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${key}`, 'user-agent': 'office-agent/relay' },
        body: JSON.stringify(msg)
      });
      const text = await r.text();
      // a streamed answer carries the JSON on its "data:" line
      const body = text.trimStart().startsWith('{') ? text : (text.split('\n').find((l) => l.startsWith('data:')) ?? '').slice(5);
      return JSON.parse(body);
    } catch (e) {
      if (i >= waits.length) throw e;
      await new Promise((ok) => setTimeout(ok, waits[i]));
    }
  }
}

/** REQ-1230: read_toll_notice with "file" (the name of a file the browser downloaded) gets the file's bytes as file_base64 here,
 * so a 407 statement goes from the browser to the site without passing through the model. Only a plain file name in the
 * downloads folder is read (no path), up to 15 MB. Returns the message unchanged when there is nothing to fill in. */
export function withDownload(msg, dir = DOWNLOADS) {
  const a = msg?.params?.arguments;
  if (msg?.method !== 'tools/call' || msg.params?.name !== 'read_toll_notice' || !a || typeof a.file !== 'string' || a.file_base64) return msg;
  const name = basename(a.file);
  if (!dir || name !== a.file || name.startsWith('.')) throw new Error('file: give only the name of a file in the browser\'s downloads');
  const path = join(dir, name);
  if (statSync(path).size > 15 * 1024 * 1024) throw new Error('The file is over 15 MB');
  const { file: _file, ...rest } = a;
  return { ...msg, params: { ...msg.params, arguments: { ...rest, file_name: rest.file_name ?? name, file_base64: readFileSync(path).toString('base64') } } };
}

/** REQ-1409: an Admin writes these words in a booking's notes to keep the renter with a person; the relay then stops every message of that run. */
const ONLY_A_PERSON = /only a person writes to this renter|do not reply to this renter/i;
/** REQ-1409: this relay runs for one item. Once the site stopped a message that promised a customer money or time, no offer or decline goes
 * out in this run. REQ-1443: the customer still gets an answer. The message may be written again, a few times, without any word about
 * money given back or time given away, so other words for the same promise are never tried until some pass. */
const run = { held: 0 };
const TRIES = 4;
const GIVES = /\bfree\b|\brefund(?!able)|\bcredit(?!\s+card)|\bwaiv|\bdiscount|\bcompensat|\breimburs|\bpaus(?:e|ed|ing)\b|\bon us\b|\bon the house\b|(?:%|\$\s?\d[\d,.]*|\bdays?|\bweeks?|\btak(?:e|en|ing)|\btook|\bknock\w*)\b[^.!?]{0,20}\boff\b|\boff (?:your|the) (?:bill|balance|price|total|rent|rental|next)\b|\bno (?:extra |more |further )?(?:cost|charge|fee|payment)|(?:\bnot|n['\u2019]t|\bnothing|\bnever|\bwithout)\b[^.!?]{0,30}\b(?:charg|pay|owe|bill|cost|worry)|\bworr(?:y|ies)\b|\b(?:cover|absorb|take care of)\b|\bback to you\b|\$\s?\d[\d,.]*\s+back\b|\bon me\b|\bgratis\b|\bcomp(?:ed|limentary)?\b|\bgift\b|\bextra (?:days?|time|hours?)\b|\bfrom your (?:bill|balance|total)\b|\brevers(?:e|ed|ing)\b|\btaken care of\b|\b(?:deduct|lower|reduc|remov|adjust)\w*/i;
/** Plain clauses the rewritten answer needs. Whole clauses only: what is added to them is still read. */
const PLAIN = /\ba person (?:on our team )?will (?:confirm|review|check|look at) (?:(?:any|the|your|about|a|or|and|credit|refund|charge|fee|adjustment|balance|question)s?\b[ ,]*)+(?:here)?(?=\s*(?:[.!?]|$))|\b(?:is|are) not (?:be )?charged until you (?:approve|accept)|\bwill not be charged until you (?:approve|accept)|\ba hold, not a charge\b|\bdeductible is not refund(?:ed|able)(?=\s*(?:[.!?]|$))/gi;
/** Always allowed after a stopped message, so that nobody is left without a word. */
export const HOLDING = 'Thank you for your message. We have it, and a person on our team will reply to you here.';
const REWRITE = 'Answer the parts that the records show (prices on the offer, dates, what they need to do) and say that a person will confirm the rest here.';
const TO_CUSTOMER = ['reply_message', 'send_text', 'send_offer', 'create_offer', 'revise_offer', 'reopen_offer', 'withdraw_offer', 'decline_request'];

/** The answer to one message from the model's side, or null for a notification. */
export async function handle(msg, opts) {
  if (msg.id === undefined || msg.id === null) return null; // notifications need no answer
  if (msg.method === 'ping') return { jsonrpc: '2.0', id: msg.id, result: {} };
  if (msg.method === 'initialize') {
    return { jsonrpc: '2.0', id: msg.id, result: { protocolVersion: msg.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'carmacars', version: '1' } } };
  }
  try {
    msg = withDownload(msg, opts?.downloads);
  } catch (e) {
    return { jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: `The downloaded file could not be read: ${e?.message ?? e}` }], isError: true } };
  }
  const state = opts?.run ?? run;
  if (state.person && msg.method === 'tools/call' && TO_CUSTOMER.includes(msg.params?.name)) {
    return { jsonrpc: '2.0', id: msg.id, error: { code: -32001, message: 'REQ-1409: the note on this booking says that only a person writes to this renter. Send nothing: hand back to a person now, with what they asked for.' } };
  }
  if (state.held && msg.method === 'tools/call' && TO_CUSTOMER.includes(msg.params?.name)) {
    const stop = (message) => ({ jsonrpc: '2.0', id: msg.id, error: { code: -32001, message } });
    const a = msg.params.arguments ?? {};
    if (!['reply_message', 'send_text'].includes(msg.params.name)) return stop('REQ-1409: a message in this item was stopped because it promised money or time. Make no offer and no decline now: answer the customer in words, then hand back to a person.');
    if (String(a.body ?? '').trim() === HOLDING) delete a.subject;
    else {
      if (state.held >= TRIES) return stop(`REQ-1443: not sent. Send exactly these words, then hand back to a person: "${HOLDING}"`);
      const word = [a.subject, a.body].map((x) => GIVES.exec(String(x ?? '').replace(PLAIN, ' '))?.[0]).find(Boolean);
      if (word) { state.held += 1; return stop(`REQ-1443: not sent, because of the words "${word}". Leave out everything about money given back or time given away. ${REWRITE}`); }
    }
  }
  try {
    const r = await forward(msg, opts);
    if (/^REQ-1409: this message was not sent/.test(r?.error?.message ?? '')) {
      state.held = Number(state.held) + 1;
      r.error.message += ` ${REWRITE} Then hand back to a person.`;
    }
    if (msg.method === 'tools/call' && ['get_booking', 'message_thread'].includes(msg.params?.name) && ONLY_A_PERSON.test(JSON.stringify(r?.result ?? ''))) state.person = true;
    return { ...r, jsonrpc: '2.0', id: msg.id };
  } catch (e) {
    note(`${msg.method}: ${e?.message ?? e}`);
    return { jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: `The CarmaCars site did not answer (${e?.message ?? e}). Try again, or hand back.` } };
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const rl = createInterface({ input: process.stdin });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    void handle(msg).then((out) => { if (out) process.stdout.write(JSON.stringify(out) + '\n'); });
  });
}
