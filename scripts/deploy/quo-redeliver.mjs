// 2026-12-04: Quo's failed deliveries to our webhook, sent again (Quo turned the webhook off on Dec 2 after every delivery
// got 401: the website on the server had no QUO_WEBHOOK_SECRET). Run by .github/workflows/quo-check.yml (input redeliver).
//
//   node --experimental-strip-types --no-warnings scripts/deploy/quo-redeliver.mjs list  --url <webhook url> --since <ISO time>
//       read only: the failed deliveries since then, counted by event type, with the first and the last
//   node --experimental-strip-types --no-warnings scripts/deploy/quo-redeliver.mjs retry --url <webhook url> --since <ISO time>
//       each failed delivery sent again (POST /webhooks/{id}/events/{delivery}/retry), 4 a second
//
// Before retry: the site must accept deliveries again (vps-health or quo-check shows 2xx), and the missed-call text should
// be off in Program settings, or callers from days ago get it now. The webhook applies each event once (phone_webhook_log,
// phone_activity.quo_id), so a second run does no harm. No phone number or text is printed.
import { listWebhooks, DEFAULT_QUO_BASE, QUO_API_VERSION } from '../../web/src/features/phone/quo-api.ts';

const key = process.env.QUO_API_KEY;
const base = (process.env.QUO_API_BASE || DEFAULT_QUO_BASE).replace(/\/$/, '');
const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const fail = (m) => { console.error(m); process.exit(1); };

const cmd = process.argv[2], url = arg('url'), since = arg('since');
if (!key) fail('QUO_API_KEY is not set');
if (!['list', 'retry'].includes(cmd) || !url || !since || !Number.isFinite(Date.parse(since))) fail('usage: quo-redeliver.mjs list|retry --url <webhook url> --since <ISO time>');

async function api(method, path) {
  const r = await fetch(`${base}${path}`, { method, headers: { authorization: key, accept: 'application/json', 'quo-api-version': QUO_API_VERSION }, signal: AbortSignal.timeout(15_000) });
  const text = await r.text();
  if (!r.ok) throw new Error(`Quo ${r.status} on ${method} ${path.split('?')[0]}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : {};
}

const hook = (await listWebhooks({ key, base })).find((w) => w.url === url);
if (!hook) fail(`No Quo webhook for ${url}`);
console.log(`Webhook ${hook.id} (${hook.status}) ${url}`);

// Pages by the cursor when Quo gives one; otherwise (Dec 4: a full page came back with no cursor) by moving the lower time
// bound to the newest delivery seen. Each delivery is kept once, by its id.
const seen = new Map();
let after = null, gt = new Date(since).toISOString(), pages = 0;
for (;;) {
  const q = new URLSearchParams({ status: 'failed', limit: '50', 'createdAt[gt]': gt });
  if (after) q.set('after', after);
  const j = await api('GET', `/webhooks/${encodeURIComponent(hook.id)}/events?${q}`);
  const page = Array.isArray(j.data) ? j.data : [];
  if (++pages === 1) console.log(`(Quo's page fields: ${Object.keys(j).join(', ')})`);
  let added = 0;
  for (const d of page) if (d?.id && !seen.has(d.id)) { seen.set(d.id, d); added++; }
  after = j.nextCursor ?? j.next_cursor ?? null;
  if (after) continue;
  if (page.length < 50 || !added || seen.size >= 5000 || pages >= 200) break;
  gt = page.map((d) => String(d.createdAt ?? '')).filter(Boolean).sort().pop() ?? gt;
}
const failed = [...seen.values()];

const byType = {};
for (const d of failed) byType[d.eventType] = (byType[d.eventType] ?? 0) + 1;
const times = failed.map((d) => String(d.createdAt ?? '')).filter(Boolean).sort();
console.log(`Failed deliveries since ${since}: ${failed.length}${failed.length ? ` (first ${times[0]}, last ${times[times.length - 1]})` : ''}`);
for (const [t, n] of Object.entries(byType).sort()) console.log(`  ${t}: ${n}`);

if (cmd === 'list') {
  // every delivery since then (any status), by day and status: shows when the failures started and whether any got through
  const all = new Map();
  let a = null, n = 0;
  do {
    const q = new URLSearchParams({ limit: '50', 'createdAt[gt]': new Date(since).toISOString() });
    if (a) q.set('after', a);
    const j = await api('GET', `/webhooks/${encodeURIComponent(hook.id)}/events?${q}`);
    for (const d of Array.isArray(j.data) ? j.data : []) if (d?.id) all.set(d.id, d);
    a = j.nextCursor ?? null;
  } while (a && ++n < 200);
  const days = {};
  for (const d of all.values()) { const k = `${String(d.createdAt ?? '').slice(0, 10)} ${d.status}`; days[k] = (days[k] ?? 0) + 1; }
  console.log(`All deliveries since ${since}: ${all.size}`);
  for (const [k, v] of Object.entries(days).sort()) console.log(`  ${k}: ${v}`);
}

if (cmd === 'retry') {
  let ok = 0, bad = 0;
  for (const d of failed.sort((a, b) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')))) {
    try { await api('POST', `/webhooks/${encodeURIComponent(hook.id)}/events/${encodeURIComponent(d.id)}/retry`); ok++; }
    catch (e) { bad++; if (bad <= 5) console.error(e.message); }
    await new Promise((r) => setTimeout(r, 250));
  }
  console.log(`Sent again: ${ok}; refused: ${bad}. Quo sends them in the background: run list again in a few minutes (what is left failed).`);
  if (bad) process.exit(1);
}
