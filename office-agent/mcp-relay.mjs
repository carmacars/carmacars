#!/usr/bin/env node
// REQ-1217 (Dec 18 2026): the agent's CarmaCars connector as a local stdio MCP server. The Agent SDK's own HTTP MCP client did
// not connect from the server container (AG-1030: "No CarmaCars Admin tools were available"; AG-1031 wrote tool calls as text),
// while the runner's plain fetch to the same /api/mcp worked. This relay speaks MCP over stdio (one JSON-RPC message per line)
// and forwards every request to the site with the agent's key, through that same fetch, with the same retries.
//   env: CARMA_SITE, CARMA_RELAY_KEY (this agent's key), CARMA_RELAY_LOG (optional file for one line per failure)
import { amountsIn, badSwitch, callPromised, falseConfirmed, promisesAgain, carTalk, givenWords, NOT_THE_WORDS, noContext, personHasThem, carNotBack, carWords, comparable, deadEnd, switchList, deniesMoney, deniesExtension, differs, emptyPromise, notYourTurn, offerNote, plainWords, promisesCall, rentalPitch, saidBefore, sentToday, urgentNow } from './plain-words.mjs';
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
export const HOLDING = 'Got your message, thanks! Your offer, payment and booking are here: carmacars.ca/account';
/** REQ-1524 (the agent audit, Jan 1 2027): the same line went to a car owner, to somebody with no booking and to one whose car had broken down. It fits
 *  what they asked, and every one of these still counts as no answer (app.msg_stall, notYourTurn), so a person or an agent answers after it. */
const ON_IT = 'Got your message, thanks! We\'re on it.';
const HOLDS = [
  [/\b(?:refund|money back|cancel\w*|complain\w*|lawyer|scam|accident|crash\w*|collision|hit|stolen|tow\w*|stuck|stranded|flat|broke\w*|dead|brakes?|steering|smoke|airbag|engine|warning|won't (?:start|open|lock)|locked out|police)\b/i, ON_IT],
  [/\bexten[ds]\w*\b|\bkeep (?:it|the (?!deposit|money)|this)\b|\b(?:longer|extra|another|one more|more) (?:days?|weeks?)\b|(?<!\bno )\blonger\b/i, 'Got your message, thanks! Your booking and the page to keep the car longer are here: carmacars.ca/account'],
  [/\b(?:pay|paid|payment|e-?transfer|etransfer|deposit|invoice|receipt|charged?|owe)\b/i, 'Got your message, thanks! Your payments and what is left to pay are here: carmacars.ca/account'],
  [/\b(?:sign|signed|signing|agreement|contract|licen[cs]e|id|selfie|upload\w*)\b/i, 'Got your message, thanks! Your agreement and the steps left are here: carmacars.ca/account']
];
/** booked: they have a booking, request or offer. Without one, and for a car owner, there is nothing for them on the account page. */
export const holdingFor = (asked, { booked = true, owner = false } = {}) => owner || !booked ? ON_IT : HOLDS.find(([re]) => re.test(String(asked ?? '').replace(/\u2019/g, "'")))?.[1] ?? HOLDING;
export const isHolding = (body) => [HOLDING, ...HOLDS.map(([, line]) => line)].some((line) => String(body ?? '').includes(line));
const onlyHolding = (body) => isHolding(body) && [HOLDING, ...HOLDS.map(([, line]) => line)].includes(String(body).trim());
const REWRITE = 'Answer the parts that the records show (prices on the offer, dates, what they need to do) and give the price and the link. Leave the rest for your hand-back.';
/** true: no agent writes to a customer. The message goes through every check and is then handed back as a draft (REQ-1459, Dec 26). */
export const PAUSED = false;
/** Bookings that only a person or their own thread writes to, on one Toronto day. */
const HANDS_OFF = { 'CC-11018': '2026-12-26' };
export const handsOff = (n, now = Date.now()) => HANDS_OFF[String(n ?? '').toUpperCase()] === new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto' }).format(now);
/** The words of an offer or a decline that the customer reads. */
const NOTE_TO_THEM = { send_offer: 'message', create_offer: 'message', revise_offer: 'message', reopen_offer: 'message', decline_request: 'note', withdraw_offer: 'note' };
const TO_CUSTOMER = ['reply_message', 'send_text', 'send_offer', 'create_offer', 'revise_offer', 'reopen_offer', 'withdraw_offer', 'decline_request'];

/** REQ-1449: small slips in a call are put right here, because each one cost a refused answer (7 days to Dec 26: 400 calls, many of them a
 * customer's reply). Only the way a call is written is corrected, never what it says or who it goes to. */
const PERSON_KEY = /^[rolpce]:[0-9a-f-]{36}$/i;
export function fit(name, args, state) {
  const a = { ...args };
  const seen = a.preview_id ? state.previews?.get(a.preview_id) : null;
  if (['message_thread', 'reply_message'].includes(name)) {
    const c = [a.convo, a.conversation, a.key, a.booking_number, a.booking].find((x) => typeof x === 'string' && x.trim());
    if (c) a.convo = (/(?:[rolpcse]:[0-9a-f-]{36}|\b(?:CC|LC)-\d+)/i.exec(c)?.[0]) ?? c;
    for (const k of ['conversation', 'key', 'booking_number', ...(name === 'message_thread' ? ['booking'] : [])]) delete a[k];
  }
  // "by email" only exists for a lead or an email sender: a renter's own portal answer goes by email too
  if (name === 'reply_message' && a.by && (a.by === 'email' ? /^[^le]:|^(?:CC|LC)-/i.test(a.convo ?? '') : /^[es]:/i.test(a.convo ?? ''))) delete a.by;
  if (name === 'reply_message' && seen && (!a.convo || a.convo.toLowerCase() === String(seen.convo).toLowerCase())) { a.convo = seen.convo; if (seen.by) a.by = seen.by; else delete a.by; }
  // the note of a To do was written again in other words between the preview and the confirm: the previewed one counts
  if (name === 'complete_todo' && seen && seen.id === a.id) return { ...seen, confirm: a.confirm, preview_id: a.preview_id };
  if (name === 'list_comms' && !a.booking && !a.renter) {
    const id = [a.convo, a.booking_number, a.renter_id].find((x) => typeof x === 'string' && x.trim());
    if (/^CC-\d+$/i.test(id ?? '')) a.booking = id;
    else if (/^r:/i.test(id ?? '') || (id && id === a.renter_id)) a.renter = id.replace(/^r:/i, '');
    if (a.booking || a.renter) for (const k of ['convo', 'booking_number', 'renter_id']) delete a[k];
  }
  // a page mark copied with a slip: the mark the site gave for this same list
  if (typeof a.cursor === 'string') { const next = state.pages?.get(pageOf(name, a)); if (next && !state.marks?.has(a.cursor)) a.cursor = next; }
  return a;
}
const pageOf = (name, { cursor: _c, limit: _l, ...rest }) => `${name} ${JSON.stringify(Object.entries(rest).sort())}`;
/** What this run has previewed and which page marks it was given. */
function remember(name, a, r, state) {
  let out;
  try { out = JSON.parse(r?.result?.content?.[0]?.text ?? ''); } catch { return; }
  if (['send_offer', 'create_offer', 'revise_offer', 'reopen_offer'].includes(name) && a.confirm && !refusal(r)) state.offered = true;
  if (out?.preview_id && !a.confirm) { const { confirm: _x, preview_id: _y, ...sent } = a; (state.previews ??= new Map()).set(out.preview_id, sent); }
  learn(name, out, state);
  if (typeof out?.next_cursor === 'string') { (state.pages ??= new Map()).set(pageOf(name, a), out.next_cursor); (state.marks ??= new Set()).add(out.next_cursor); }
}
/** Where a rate, a code or a payment is read. A message, an email or a To do can hold an old amount, so none of those counts. */
const SOURCES = ['get_car', 'list_cars', 'find_promo_code', 'get_booking_invoice', 'etransfer_receipts', 'etransfer_check', 'get_booking'];
/** REQ-1459: the amounts and percentages the records gave in this run. */
function learn(name, out, state) {
  if (!SOURCES.includes(name)) return;
  const seen = (state.seen ??= new Set()), percents = (state.percents ??= new Set());
  const walk = (x, k = '') => {
    if (Array.isArray(x)) for (const y of x) walk(y, k);
    else if (x && typeof x === 'object') for (const [key, y] of Object.entries(x)) walk(y, key);
    else if (typeof x === 'number' && /cents/.test(k)) seen.add(Math.abs(x));
    else if (typeof x === 'number' && /percent|_bps$/.test(k)) percents.add(/_bps$/.test(k) ? x / 100 : x);
    else if (typeof x === 'string') for (const m of x.matchAll(/(\d+(?:\.\d+)?) ?%/g)) percents.add(Number(m[1]));
  };
  walk(out);
}
/** Why the site refused a call, in either of the two ways it says so. */
const refusal = (r) => r?.error?.message ?? (r?.result?.isError ? r.result.content?.[0]?.text ?? '' : '');
/** The other way to the same person, when the one asked for does not exist. */
function otherWay(a, why) {
  if (/has no booking to write about/.test(why) && a.by !== 'sms') return 'sms';
  if (/stopped our texts/.test(why) && a.by !== 'portal') return 'portal';
  if (/No phone number to text/.test(why)) return /^l:/i.test(a.convo ?? '') ? 'email' : /^(?:[ro]:|CC-)/i.test(a.convo ?? '') && a.by !== 'portal' ? 'portal' : null;
  return null;
}

/** REQ-1455: the Agent SDK puts an answer over 50,000 characters in a file and shows the model only its first 2,000. An agent has no file
 * tool, so of a long conversation it saw the oldest lines and told a customer an old car and price. No answer passes this size here. */
export const FITS = 40_000;
const NEWEST_LAST = ['message_thread', 'list_comms'];
/** The part of our automatic emails that is the same every time. */
const FOOTER = /\n-{20,}\n+Help: [\s\S]*$/;
export function shorten(name, r) {
  const c = r?.result?.content?.[0];
  if (c?.type !== 'text') return r;
  let j;
  try { j = JSON.parse(c.text); } catch { j = null; }
  const put = (x) => ({ ...r, result: { ...r.result, content: [{ ...c, text: typeof x === 'string' ? x : JSON.stringify(x) }, ...r.result.content.slice(1)] } });
  const cut = (x, n) => (typeof x === 'string' ? (x.length > n ? `${x.slice(0, n)} [cut]` : x) : Array.isArray(x) ? x.map((y) => cut(y, n)) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, cut(v, n)])) : x);
  if (Array.isArray(j?.items) && NEWEST_LAST.includes(name)) {
    const items = j.items.map((i) => (typeof i?.body === 'string' ? { ...i, body: i.body.replace(FOOTER, '') } : i));
    let from = items.length, size = JSON.stringify({ ...j, items: [] }).length;
    while (from > 0 && (from === items.length || size + JSON.stringify(items[from - 1]).length < FITS - 500)) size += JSON.stringify(items[--from]).length + 1;
    return put({ ...j, ...(from ? { left_out: `The ${from} oldest items are not shown. The last item here is the newest${j.next_cursor ? ' of this page: read the next page too' : ''}.` } : {}), items: items.slice(from).map((i) => (JSON.stringify(i).length > FITS / 2 ? cut(i, 8000) : i)) });
  }
  if (c.text.length <= FITS) return r;
  if (!j) return put(`${c.text.slice(0, FITS)} [cut: ask for less]`);
  const short = cut(j, 300);
  if (!Array.isArray(short.items)) return put(JSON.stringify(short).length <= FITS ? short : `${JSON.stringify(short).slice(0, FITS)} [cut: ask for less]`);
  let n = short.items.length;
  while (n > 1 && JSON.stringify({ ...short, items: short.items.slice(0, n) }).length > FITS - 500) n = Math.floor(n * 0.8);
  // a page mark would skip the rows that are not shown
  return put({ ...short, items: short.items.slice(0, n), ...(n < short.items.length ? { left_out: `Only the first ${n} of ${short.items.length} are shown. Ask again with limit ${n} and go on with its next_cursor.`, next_cursor: null } : {}) });
}

/** true: their own message names this car. */
const badSwitchAsked = (asked, car) => carWords(car).some((w) => String(asked ?? '').toLowerCase().includes(w.toLowerCase()));
/** They ask for another kind of car: then a car that is no match for the first is what they want. */
const OTHER_KIND = /\b(?:suvs?|trucks?|pick-?up truck|vans?|minivan|sedans?|convertible|coupe|[5-8][ -]?(?:seats?|seaters?|passengers?|people)|bigger|larger|smaller|cheaper|nicer|any(?:thing| car| vehicle)|whatever)\b/i;

/** REQ-1455: what the site shows for this person at this moment, read by code when a message to them is previewed and again when it is sent. */
const MORE_TIME = /\b(?:extend|extension|longer|keep|more (?:days?|time)|extra (?:days?|week)|another (?:days?|week)|price|cost|how much)\b/i;
const OPEN = ['requested', 'offered', 'tentative', 'pending_payment', 'confirmed', 'on_rent'];
const money = (c) => `$${(c / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const lastDay = (day, at) => { const local = new Date(at).toLocaleDateString('en-CA', { timeZone: 'America/Toronto' }); return new Date(Date.parse(at) + Date.parse(day) - Date.parse(local)).toISOString(); };
const UBER_WEEK = 40000, DRIVES = /\b(?:uber|lyft|door ?dash|skip ?the ?dishes|instacart|ride ?-?shar(?:e|ing)|delivery driv(?:er|ing)|hopp)\b/i;
/** REQ-1401: what a sum is made of may be said only in the sentence that also says what is open now, and never as the debt itself: "$540.00 in
 * all, $300.00 paid, $240.00 open" goes, "$540.00 owing" and "pay $540.00" do not. */
const AS_DEBT = /\b(?:owes?|owed|owing|pay|be paid|send|transfer|outstanding|balance|due|open|unpaid|left|remain(?:s|ing)?|still)\b/i;
const withParts = (body, { cents, made = [] }) => {
  const ok = new Set(cents);
  const no = new Set();
  for (const part of String(body ?? '').split(/(?<=[.!?])(?<!\bincl\.)\s+/i)) {
    const named = amountsIn(part);
    for (const piece of part.split(/[,;:()]\s+|\s\(|\s(?:and|of which|so)\s/i)) for (const c of amountsIn(piece)) {
      const at = made.filter((x) => x.parts.includes(c));
      if (!at.length || cents.has(c)) continue;
      (at.some((x) => x.open.some((o) => o > 0 && named.includes(o))) && !AS_DEBT.test(piece) ? ok : no).add(c);
    }
  }
  for (const c of no) ok.delete(c);
  return ok;
};
async function record(convo, opts) {
  const ask = async (name, args) => { const r = await forward({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, opts); if (refusal(r)) throw new Error(refusal(r)); return JSON.parse(r.result.content[0].text); };
  const th = await ask('message_thread', { convo });
  const books = th.context?.bookings ?? (th.same_person?.length ? (await ask('message_thread', { convo: th.same_person[0] })).context?.bookings : null) ?? [];
  // REQ-1482: the fleet's classes and prices; with no list the message is still checked for everything else
  // With nothing open, what they asked for is the lead's car, or else the car of their newest booking (Dec 29: asked for an Elantra N, texted a Cayenne).
  const had = books.some((x) => OPEN.includes(x.status)) ? null : th.context?.car ?? books[0]?.car ?? null;
  const fleet = had || books.some((x) => OPEN.includes(x.status)) ? (await ask('list_cars', { limit: 200 }).catch(() => null))?.items ?? [] : [];
  const theirCar = had ? fleet.find((c) => c.car === had || c.car.endsWith(` ${had}`))?.car : null;
  const mine = theirCar ? [theirCar] : [];
  // REQ-1480: message_thread leaves out some texts (Dec 29: two to one person), so the calls and texts are read by the renter too
  const renter = th.context?.kind === 'renter' ? th.context.id : th.same_person?.[0]?.slice(2);
  const phone = renter ? (await ask('list_comms', { renter, kinds: ['sms', 'call'], limit: 200, from: new Date(Date.now() - 8 * 86_400_000).toISOString() }).catch(() => null))?.items ?? [] : [];
  const seen = new Set((th.items ?? []).filter((i) => i.channel === 'sms' || i.channel === 'call').map((i) => Date.parse(i.at)));
  const extraItems = phone.filter((i) => !seen.has(Date.parse(i.at))).map((i) => ({ at: i.at, dir: i.direction === 'in' ? 'in' : 'out', channel: i.kind === 'call' ? 'call' : 'sms', body: i.body ?? i.summary ?? 'Call', by: i.direction === 'in' ? null : i.sender ?? null }));
  if (extraItems.length) th.items = [...(th.items ?? []), ...extraItems].sort((x, y) => Date.parse(x.at) - Date.parse(y.at));
  const now = [], made = [], cents = new Set(), places = [], deposits = new Set(), open = [], due = [], percents = new Set(), out = [], ext = [], held = books.filter((x) => ['confirmed', 'on_rent'].includes(x.status)).map((x) => x.number);
  let holds = false;
  const lastIn = (th.items ?? []).filter((i) => i.dir === 'in' && i.body).slice(-3).map((i) => i.body).join(' ');
  for (const b of books.filter((x) => OPEN.includes(x.status)).slice(0, 4)) {
    const g = await ask('get_booking', { booking_number: b.number });
    const all = [g.total_due_cents, g.owed_cents, g.paid_cents, g.deposit_cents, g.deposit_recorded?.amount_cents, ...(g.price_lines ?? []).map((l) => l.cents)].filter(Number.isFinite);
    for (const c of [...all, g.deposit_cents * 2, g.owed_cents + g.deposit_cents, g.owed_cents + g.deposit_cents * 2]) if (Number.isFinite(c)) cents.add(Math.abs(c));
    open.push({ number: g.booking_number, pickup_at: g.pickup_at, return_at: g.return_at });
    mine.push(g.car);
    // REQ-1518: the extension they asked for and the price of each length, as their extend page shows them
    const x = g.extension, asks = [x?.open, ...(x?.prices ?? [])].filter(Boolean);
    for (const c of [x?.per_day_cents, ...asks.map((p) => p.total_cents)]) if (c > 0) cents.add(c);
    // the dates of the other lengths only when they ask about more time
    for (const p of MORE_TIME.test(lastIn) ? asks : x?.open ? [x.open] : []) open.push({ number: g.booking_number, pickup_at: g.pickup_at, return_at: p.new_return_at });
    if (asks.some((p) => p.total_cents > 0)) ext.push({ number: g.booking_number, page: x.page, open: x.open ?? null });
    // REQ-1478: the renter before still has the car, or the next renter waits for the car this renter has
    if (g.car_still_out) { out.push(g.booking_number); open.push({ number: g.booking_number, pickup_at: g.pickup_at, return_at: g.car_still_out.agreed_at ?? g.car_still_out.due_at }); }
    if (g.next_renter_waits) { holds = true; open.push({ number: g.booking_number, pickup_at: g.next_renter_waits.pickup_at, return_at: g.next_renter_waits.pickup_at }); }
    // REQ-1496: the last day the insurer authorized, at the return's hour; it can be before the return on the booking
    if (g.insurer_covered_to) open.push({ number: g.booking_number, pickup_at: g.pickup_at, return_at: lastDay(g.insurer_covered_to, g.return_at) });
    // REQ-1464: what a booking still asks for. A deposit that is held or paid is not asked for.
    if (['pending_payment', 'confirmed', 'on_rent'].includes(g.status)) due.push({ number: g.booking_number, owed_cents: g.owed_cents ?? 0, deposit_cents: g.deposit_waived || g.deposit_recorded && !['pending', 'failed'].includes(g.deposit_recorded.status) ? 0 : g.deposit_cents ?? 0 });
    if (Number.isFinite(g.deposit_cents)) for (const c of [g.deposit_cents, g.deposit_cents * 2]) deposits.add(c);
    for (const l of g.price_lines ?? []) for (const m of String(l.label ?? '').matchAll(/(\d+(?:\.\d+)?) ?%/g)) percents.add(Number(m[1]));
    if (ONLY_A_PERSON.test(JSON.stringify(g))) throw new Error('a note keeps this renter with a person');
    places.push(...[g.pickup_place, g.return_place].filter(Boolean));
    now.push(`${g.booking_number}: ${g.car}, status ${g.status}, pickup ${g.pickup_at}, return ${g.return_at},${g.insurer_covered_to ? ` insurance authorized to ${g.insurer_covered_to},` : ''} total ${money(g.total_due_cents ?? 0)} with tax, paid ${money(g.paid_cents ?? 0)}, still owed ${money(g.owed_cents ?? 0)}, deposit ${money(g.deposit_cents ?? 0)} by credit card, ${money((g.deposit_cents ?? 0) * 2)} by debit or e-Transfer${g.deposit_recorded && !['pending', 'failed'].includes(g.deposit_recorded.status) ? ' (we have it)' : ''}${g.car_still_out ? '. THE CAR IS NOT BACK from the renter before: the pickup time is not certain' : ''}${g.next_renter_waits ? `. THE NEXT RENTER WAITS for this car at ${g.next_renter_waits.pickup_at}` : ''}${g.extension?.open ? `. ASKED TO EXTEND to ${g.extension.open.new_return_at} for ${money(g.extension.open.total_cents ?? 0)}, ${g.extension.open.state}. Page: ${g.extension.page}` : ''}`);
  }
  // REQ-1539: what they owe on any booking, a closed one too, with the pay links that are open; and an amount they offer themselves, up to that
  const owes = (th.owes ?? []).filter((o) => !o.do_not_ask), offered = (th.items ?? []).filter((i) => i.dir === 'in' && i.body).slice(-5).flatMap((i) => amountsIn(i.body));
  for (const o of owes) {
    const all = (o.rental_cents ?? 0) + (o.later_cents ?? 0);
    for (const c of [o.rental_cents, o.later_cents, all, o.one_link_at_most_cents, ...(o.open_link_cents ?? [])]) if (c > 0) cents.add(c);
    made.push({ open: [o.rental_cents, o.later_cents, all], parts: amountsIn(`${o.rental_made_of ?? ''} ${o.later_made_of ?? ''}`) });
    for (const c of offered) if (c > 0 && c <= all) for (const x of [c, all - c]) cents.add(x);
    if (!open.some((b) => b.number === o.booking)) open.push({ number: o.booking, pickup_at: o.pickup_at, return_at: o.return_at });
    if (!due.some((d) => d.number === o.booking)) due.push({ number: o.booking, owed_cents: all, deposit_cents: 0 });
    now.push(`${o.booking}: ${o.car} OWES ${money(all)} now${o.later_for ? ` (${o.later_for})` : ''}`);
  }
  // REQ-1551: the owner's weekly price for somebody who drives for Uber, Lyft or a delivery app, in their own words; up to 4 weeks. It is never a deposit.
  if ((th.items ?? []).some((i) => i.dir === 'in' && DRIVES.test(i.body ?? ''))) for (const n of [1, 2, 3, 4]) cents.add(UBER_WEEK * n);
  const total = owes.reduce((n, o) => n + (o.rental_cents ?? 0) + (o.later_cents ?? 0), 0);
  if (total) cents.add(total);
  for (const o of (th.owes ?? []).filter((x) => x.do_not_ask)) now.push(`${o.booking}: ASK FOR NO MONEY, ${o.do_not_ask}`);
  const last = (th.items ?? []).filter((i) => i.dir === 'in' || (i.dir === 'out' && i.by)).slice(-2).map((i) => `${i.at} ${i.dir === 'in' ? 'from them' : 'from us'}: ${String(i.body ?? '').slice(0, 400)}`);
  // REQ-1459: the places a message may name (our office, this person's own pickup and return places), and what we already wrote
  const office = (await ask('get_settings', { section: 'site' })).site?.street_address;
  if (!office) throw new Error('our address could not be read');
  const asked = String((th.items ?? []).filter((i) => i.dir === 'in' && i.body).at(-1)?.body ?? '').slice(0, 400);
  // REQ-1485: a car owner, or a lead about listing their own car
  const carOwner = th.context?.kind === 'owner' || /^owner_/.test(th.context?.lead_kind ?? '');
  // the owner dropped it, they say they paid, or a person looks at it: nobody asks
  const noDebt = !owes.length && (th.owes ?? []).length > 0;
  return { made, noDebt, any: books.length > 0, carOwner, fleet, mine, asked, now, cents, last, deposits, percents, due, bookings: open, places: [office, ...places], sent: sentToday(th.items), turn: th.person_asked ? null : notYourTurn(th.items, Date.now(), { waits: out.length > 0 }), items: th.items, words: th.person_words ?? null, after: th.person_task_after === true, held, out, ext, holds, hands: open.some((b) => handsOff(b.number)) };
}
/** REQ-1459: "We'll give you a call" is true only when an Admin has that call as a To do with the number. The site opens it (check: only says
 * whether it can). Returns why the words may not go, or null. */
const CALL_TIME = /\b(?:today|tonight|tomorrow|soon|shortly|right away|now|minutes?|hours?|asap|morning|afternoon|evening|\d{1,2}(?::\d{2})? ?[ap]\.?m)\b/i;
async function call(convo, body, check, about, { site = SITE, key = KEY, f = fetch } = {}) {
  const line = body.split(/(?<=[.!?])\s+/).find((x) => promisesCall(x)) ?? body;
  if (CALL_TIME.test(line)) return 'Name no time for the call: say only "We\'ll give you a call".';
  let r;
  try {
    r = await (await f(`${site}/api/agent`, { method: 'POST', signal: AbortSignal.timeout(60_000), headers: { 'content-type': 'application/json', authorization: `Bearer ${key}`, 'user-agent': 'office-agent/relay' }, body: JSON.stringify({ op: 'call', args: { convo, check, about } }) })).json();
  } catch (e) { note(`call: ${e?.message ?? e}`); }
  return r?.ok && r.call ? null : `No call To do could be opened${r?.no_number ? ', because we have no phone number of theirs: ask for it' : ''}. Leave the call out of the message and write "CALL" and what they want in your hand-back.`;
}
/** REQ-1459: why a message may not go to this person now, or null. Read with the record of this second. */
function wrong(body, rec, state, { owner = false, text = true, sms = false } = {}) {
  if (rec.hands) return 'Another thread has this customer today. Send nothing: finish as done.';
  // REQ-1524: a person gave the exact words: no others go, and what only a person can know (a new time, another car) is not held to the record. They chose how long it is, too.
  const given = givenWords(body, rec.words);
  if (given === 'other') return NOT_THE_WORDS;
  if (given === 'given') return (rec.after ? null : personHasThem(rec.items, Date.now(), { waits: rec.holds || rec.out.length > 0 })) ?? carTalk(body) ?? rec.turn ?? plainWords(body, { places: rec.places, sent: rec.sent, owner, text, length: false })
    ?? (owner ? null : deniesMoney(body, rec.due) ?? deniesExtension(body, rec.ext));
  const urgent = urgentNow(body, rec.items, { ...rec, sms });
  // once in a run: when nothing fits them, the second try goes
  const no = owner || rec.carOwner || state.deadEnd ? null : deadEnd(body, process.env.CARMA_CARS, rec.asked);
  if (no) { state.deadEnd = true; return no; }
  if (rec.noDebt && /\b(?:you (?:still )?owe|owing|outstanding|unpaid|overdue|past due|still (?:due|open|to pay)|remaining balance)\b/i.test(body)) return 'The record says that nobody asks this person for money now. Leave the money out.';
  return (owner ? null : (rec.after ? null : personHasThem(rec.items, Date.now(), { waits: rec.holds || rec.out.length > 0 })) ?? carTalk(body)) ?? (owner || urgent ? null : rec.turn) ?? (rec.carOwner ? rentalPitch(body, rec.asked) : null) ?? (urgent ? null : saidBefore(body, rec.items)) ?? emptyPromise(body, state.offered) ?? (state.promised ?? process.env.CARMA_PROMISED ? promisesAgain(body) : null) ?? (owner || rec.carOwner ? null : falseConfirmed(body, rec.held)) ?? (owner ? null : noContext(body, rec.fleet) ?? badSwitch(body, rec))
    ?? (owner ? null : carNotBack(body, rec.out)) ?? plainWords(body, { places: rec.places, sent: rec.sent, owner, text })
    ?? (owner ? null : deniesMoney(body, rec.due) ?? deniesExtension(body, rec.ext) ?? differs(body, { bookings: rec.bookings, cents: withParts(body, rec), deposits: rec.deposits, seen: state.seen, percents: new Set([...rec.percents, ...(state.percents ?? [])]) }));
}

/** REQ-1276: the descriptions of all 203 tools were sent again at every step of a run (about 80,000 tokens) and were most of its cost. An agent
 *  gets only those it may use: the read-only ones and its role's writes. With no list everything stays, as before. */
const WRITE = process.env.CARMA_RELAY_WRITE ? process.env.CARMA_RELAY_WRITE.split(',') : null;
export function onlyUsable(r, write) {
  const tools = r?.result?.tools;
  return write && Array.isArray(tools) ? { ...r, result: { ...r.result, tools: tools.filter((t) => t.annotations?.readOnlyHint || write.includes(t.name)) } } : r;
}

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
  // REQ-1564: the amounts of their own invoice, which no tool shows (app.agent_invoice_facts); the site read them for this item
  state.seen ??= new Set((process.env.CARMA_AMOUNTS ?? '').split(',').filter(Boolean).map(Number));
  const tool = msg.method === 'tools/call' ? msg.params?.name : null;
  if (tool) msg = { ...msg, params: { ...msg.params, arguments: fit(tool, msg.params.arguments ?? {}, state) } };
  const no = (message) => ({ jsonrpc: '2.0', id: msg.id, error: { code: -32001, message } });
  const paused = opts?.paused ?? PAUSED;
  if (tool && TO_CUSTOMER.includes(tool)) {
    const a = msg.params.arguments, words = a[NOTE_TO_THEM[tool]];
    if ([a.booking, a.booking_number, a.convo].some((x) => handsOff(x))) return no('REQ-1459: another thread has this customer today. Send nothing and change nothing on this booking: finish as done.');
    const why = typeof words === 'string' ? plainWords(words, { text: false }) ?? offerNote(words) : null;
    if (why) return no(`REQ-1459: not sent. ${why}`);
    if (typeof words === 'string' && promisesCall(words)) return no('REQ-1459: not sent. Leave the call out of this message: a call is promised only in reply_message or send_text, which open the To do for it.');
  }
  if (state.person && msg.method === 'tools/call' && TO_CUSTOMER.includes(msg.params?.name)) {
    return { jsonrpc: '2.0', id: msg.id, error: { code: -32001, message: 'REQ-1409: the note on this booking says that only a person writes to this renter. Send nothing: hand back to a person now, with what they asked for.' } };
  }
  if (state.held && msg.method === 'tools/call' && TO_CUSTOMER.includes(msg.params?.name)) {
    const stop = (message) => ({ jsonrpc: '2.0', id: msg.id, error: { code: -32001, message } });
    const a = msg.params.arguments ?? {};
    if (!['reply_message', 'send_text'].includes(msg.params.name)) return stop('REQ-1409: a message in this item was stopped because it promised money or time. Make no offer and no decline now: answer the customer in words, then hand back to a person.');
    if (onlyHolding(a.body)) delete a.subject;
    else {
      if (state.held >= TRIES) {
        const r = a.convo || a.booking ? await record(a.convo ?? a.booking, opts).catch(() => null) : null;
        return stop(`REQ-1443: not sent. Send exactly these words, then hand back to a person: "${r ? holdingFor(r.asked, { booked: r.any, owner: /^o:/i.test(a.convo ?? '') }) : HOLDING}"`);
      }
      const word = [a.subject, a.body].map((x) => GIVES.exec(String(x ?? '').replace(PLAIN, ' '))?.[0]).find(Boolean);
      if (word) { state.held += 1; return stop(`REQ-1443: not sent, because of the words "${word}". Leave out everything about money given back or time given away. ${REWRITE}`); }
    }
  }
  // REQ-1482: an agent does not move somebody to a car that is no match, unless they named it
  if (['send_offer', 'revise_offer'].includes(tool) && msg.params.arguments.vehicle_id) {
    const a = msg.params.arguments;
    let why = null;
    try {
      const rec2 = await record(a.booking ?? a.booking_number, opts);
      const theirs = rec2.bookings.findIndex((b) => b.number === String(a.booking ?? a.booking_number).toUpperCase());
      const next = rec2.fleet.find((c) => c.vehicle_id === a.vehicle_id), had = rec2.fleet.find((c) => c.car === rec2.mine[Math.max(0, theirs)]);
      if (next && had && next.car !== had.car && !comparable(had, next) && !badSwitchAsked(rec2.asked, next.car)) why = `${next.car} is no match for the ${had.car} they wanted. ${switchList(had, rec2.fleet)}`;
    } catch (e) { note(`switch: ${e?.message ?? e}`); }
    if (why) return no(`REQ-1482: not sent. ${why}`);
  }
  // REQ-1524: the same for a new offer to somebody who has or wanted another car, unless they asked for another kind
  if (tool === 'create_offer' && msg.params.arguments.renter_id && !msg.params.arguments.confirm) {
    const a = msg.params.arguments;
    let why = null;
    try {
      const rec2 = await record(`r:${a.renter_id}`, opts), next = rec2.fleet.find((c) => c.vehicle_id === a.vehicle_id);
      const had = rec2.fleet.filter((c) => rec2.mine.includes(c.car));
      if (next && had.length && !had.some((c) => c.car === next.car || comparable(c, next)) && !badSwitchAsked(rec2.asked, next.car) && !OTHER_KIND.test(rec2.asked)) why = `${next.car} is no match for the ${had[0].car} they wanted. ${switchList(had[0], rec2.fleet)}`;
    } catch (e) { note(`switch: ${e?.message ?? e}`); }
    if (why) return no(`REQ-1482: not sent. ${why}`);
  }
  // REQ-1455, REQ-1459: a message is held to the record of this moment, when it is previewed and again in the second it is sent. With no
  // record nothing goes out (Dec 26: a check that could not read its record let every message through)
  let rec = null;
  if (tool === 'reply_message' || tool === 'send_text') {
    const a = msg.params.arguments, prev = a.confirm ? state.previews?.get(a.preview_id) : null;
    const convo = tool === 'reply_message' ? a.convo : a.booking, body = String(prev?.body ?? a.body ?? '').trim();
    if (!convo) return no('REQ-1459: not sent. Give booking, or answer with reply_message and the convo of this person: a message goes out only when its conversation can be read first.');
    try { rec = await record(convo, opts); } catch (e) { note(`record: ${e?.message ?? e}`); }
    if (!rec) return no('REQ-1459: not sent. The booking and the conversation could not be read just now, or a note keeps this customer with a person. Read them (message_thread, get_booking) and try once more, or hand back.');
    rec.text = `The record now:\n${rec.now.join('\n') || 'no open booking, request or offer'}\nNewest messages:\n${rec.last.join('\n') || 'none'}`;
    const was = a.confirm ? state.records?.get(a.preview_id) : null;
    if (a.confirm && !was) return no('REQ-1459: not sent. Preview the message in this run first.');
    if (was && was !== rec.text) return no(`REQ-1455: not sent. The booking or the conversation changed after your preview. Read what follows, correct your message and preview it again.\n${rec.text}`);
    // the holding line is plain, so only whose turn it is counts
    const owner = /^o:/i.test(convo), why = onlyHolding(body) ? (rec.hands ? 'Another thread has this customer today.' : owner ? null : rec.turn) : wrong(body, rec, state, { owner, text: !(a.by === 'email' || /^e:/i.test(convo)), sms: tool === 'send_text' });
    if (why) { note('REQ-1459: stopped'); return no(`REQ-1459: not sent. ${why}\n${rec.text}`); }
    if (promisesCall(body)) {
      const no2 = await call(convo, body, paused || !a.confirm, rec.asked, opts);
      if (no2) return no(`REQ-1459: not sent. ${no2}`);
    }
    if (paused) { note('REQ-1459: draft'); return no('REQ-1459: this draft passed every check and was NOT sent: messages to customers wait today. Send nothing and try no other way. Finish the rest of your item, then hand back, and put "DRAFT: " and these exact words in your summary.'); }
  }
  try {
    let r = await forward(msg, opts);
    const by = tool === 'reply_message' && !msg.params.arguments.confirm ? otherWay(msg.params.arguments, refusal(r)) : null;
    if (by) {
      const other = { ...msg, params: { ...msg.params, arguments: { ...msg.params.arguments, by } } };
      const r2 = await forward(other, opts);
      if (!refusal(r2)) { r = r2; msg = other; }
    }
    if (tool) remember(tool, msg.params.arguments, r, state);
    if (msg.method === 'tools/list') r = onlyUsable(r, opts?.write ?? WRITE);
    if (rec && !msg.params.arguments.confirm && !refusal(r)) {
      const c = r?.result?.content?.[0];
      let p;
      try { p = JSON.parse(c?.text ?? ''); } catch { p = null; }
      if (p?.preview_id) {
        (state.records ??= new Map()).set(p.preview_id, rec.text);
        r = { ...r, result: { ...r.result, content: [{ ...c, text: JSON.stringify({ ...p, check_before_you_confirm: `REQ-1455: every car, price, date and offer in your message must be the one below. If one differs, or someone here already answered, do not confirm. ${rec.text}` }) }] } };
      }
    }
    if (/^REQ-1409: this message was not sent/.test(r?.error?.message ?? '')) {
      state.held = Number(state.held) + 1;
      r.error.message += ` ${REWRITE} Then hand back to a person.`;
    }
    if (msg.method === 'tools/call' && ['get_booking', 'message_thread'].includes(msg.params?.name) && ONLY_A_PERSON.test(JSON.stringify(r?.result ?? ''))) state.person = true;
    return { ...(tool ? shorten(tool, r) : r), jsonrpc: '2.0', id: msg.id };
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
