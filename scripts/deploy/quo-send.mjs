// REQ-832: sends short texts from the CarmaCars Quo line, one batch at a time. Run only by hand through
// .github/workflows/quo-send.yml (workflow_dispatch). Dry run by default: it prints what it would send and sends nothing.
//
//   node --experimental-strip-types --no-warnings scripts/deploy/quo-send.mjs --messages '<json>' [--send yes] [--from <E.164>]
//
// --messages: JSON array of {to, content, booking?}. Rules (each message that breaks one is skipped, with the reason):
//   to is a Canadian number (Quo texts to US numbers fail until carrier registration); content has no email address and no
//   phone number (REQ-613); booking CC-10597 is never texted; one text a number a batch; content is at most 320 characters;
//   no text if we texted that number, or it texted us, in the last 48 hours (read from Quo; if Quo cannot answer, the number is skipped).
// Needs QUO_API_KEY. QUO_API_BASE overrides the Quo address. Logs show the last 4 digits of a number only.
import { listNumbers, sendText, DEFAULT_QUO_BASE } from '../../web/src/features/phone/quo-api.ts';

const key = process.env.QUO_API_KEY;
const base = process.env.QUO_API_BASE || DEFAULT_QUO_BASE;
const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const fail = (m) => { console.error(m); process.exit(1); };
if (!key) fail('QUO_API_KEY is not set');

const CA_AREA = new Set(['204', '226', '236', '249', '250', '263', '289', '306', '343', '354', '365', '367', '368', '382', '403', '416', '418', '428', '431', '437', '438', '450', '468', '474', '506', '514', '519', '548', '579', '581', '584', '587', '604', '613', '639', '647', '672', '683', '705', '709', '742', '753', '778', '780', '782', '807', '819', '825', '867', '873', '879', '902', '905']);
const NEVER_BOOKINGS = new Set(['CC-10597']);

let list;
try { list = JSON.parse(arg('messages') ?? ''); } catch { fail('--messages must be a JSON array of {to, content, booking?}'); }
if (!Array.isArray(list) || !list.length) fail('--messages must be a non-empty JSON array');

const toE164 = (s) => { const d = String(s ?? '').replace(/[^0-9]/g, '').replace(/^1(?=\d{10}$)/, ''); return d.length === 10 ? `+1${d}` : null; };
const tail = (n) => `…${String(n).slice(-4)}`;
const contactLeak = (t) => /[^\s@]+@[^\s@]+/.test(t) || /(?:\d[\s().-]*){7,}/.test(t);

const o = { key, base };
// Quo history of one number on our line: GET /v1/messages?phoneNumberId&participants&createdAfter. Throws when Quo does not answer.
async function recentWith(phoneNumberId, to, tries = 0) {
  const since = new Date(Date.now() - 48 * 3600e3).toISOString();
  const q = new URLSearchParams({ phoneNumberId, createdAfter: since, maxResults: '10' });
  q.append('participants', to);
  const r = await fetch(`${base.replace(/\/$/, '')}/v1/messages?${q}`, { headers: { authorization: key, accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
  if (r.status === 429 && tries < 4) { await new Promise((ok) => setTimeout(ok, 1500 * (tries + 1))); return recentWith(phoneNumberId, to, tries + 1); }
  if (!r.ok) throw new Error(`Quo ${r.status}`);
  return ((await r.json())?.data ?? []).length;
}
let from = arg('from') ? toE164(arg('from')) : null;
const nums = await listNumbers(o);
if (!from) {
  if (nums.length !== 1) fail(`Pass --from: this workspace has ${nums.length} numbers`);
  from = toE164(nums[0].number);
}
const line = nums.find((n) => toE164(n.number) === from);
if (!line) fail('The from number is not in this Quo workspace');
const send = arg('send') === 'yes';
const seen = new Set();
let sent = 0, skipped = 0, failed = 0;
for (const m of list) {
  const to = toE164(m?.to), content = String(m?.content ?? '').trim();
  const why = !to ? 'not a 10-digit number' : !CA_AREA.has(to.slice(2, 5)) ? 'not a Canadian number' : seen.has(to) ? 'second text to the same number' : NEVER_BOOKINGS.has(String(m.booking ?? '').toUpperCase()) ? 'booking is on the never-text list'
    : !content ? 'empty text' : content.length > 320 ? 'over 320 characters' : contactLeak(content) ? 'contains an email address or phone number (REQ-613)' : null;
  if (why) { skipped++; console.log(`SKIP ${to ? tail(to) : '?'} ${m?.booking ?? ''}: ${why}`); continue; }
  seen.add(to);
  await new Promise((ok) => setTimeout(ok, 400)); // Quo answers 429 to a fast run of history reads
  try { if (await recentWith(line.id, to)) { skipped++; console.log(`SKIP ${tail(to)} ${m.booking ?? ''}: texted in the last 48 hours`); continue; } }
  catch (e) { skipped++; console.log(`SKIP ${tail(to)} ${m.booking ?? ''}: Quo history could not be read (${e.message})`); continue; }
  if (!send) { console.log(`DRY ${tail(to)} ${m.booking ?? ''}: ${content}`); continue; }
  try { const r = await sendText(o, { from, to, content }); sent++; console.log(`SENT ${tail(to)} ${m.booking ?? ''} id=${r.id} status=${r.status}`); }
  catch (e) { failed++; console.log(`FAIL ${tail(to)} ${m.booking ?? ''}: ${e.message}`); }
}
console.log(`${send ? 'Sent' : 'Dry run, would send'} ${send ? sent : list.length - skipped}, skipped ${skipped}${send ? `, failed ${failed}` : ''}`);
if (failed) process.exit(1);
