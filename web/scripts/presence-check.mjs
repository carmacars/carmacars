// REQ-1334 (7545): the weekly read of our live listings and links, run by the gsc workflow (every 3 hours; the database gives a
// page once a week). IN: app.presence_check_due() ({phone, postal, pages: [{id, kind, url}]}); OUT: [{id, result, note}] for
// app.presence_check_store. Prints counts only: the workflow's log is public.
//   IN=due.json OUT=found.json node --experimental-strip-types --no-warnings web/scripts/presence-check.mjs
import fs from 'node:fs';
import { MAX_REDIRECTS, privateHost } from '../src/features/calendar/sync-run.ts';
import { readPresence } from '../src/features/web-presence/check.ts';

const due = JSON.parse(fs.readFileSync(process.env.IN, 'utf8') || '{}');
async function read(url) {
  let u = url;
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    if (!u.startsWith('https://') || privateHost(u)) return null;
    const r = await fetch(u, { redirect: 'manual', headers: { 'user-agent': 'Mozilla/5.0 (compatible; listing check)', accept: 'text/html' }, signal: AbortSignal.timeout(20_000) });
    const to = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null;
    if (!to) return { status: r.status, html: (await r.text()).slice(0, 3_000_000) };
    await r.body?.cancel();
    u = new URL(to, u).href;
  }
  return null;
}
const found = [];
for (const p of due.pages ?? []) {
  const page = await read(p.url).catch(() => null);
  found.push({ id: p.id, ...(page ? readPresence({ kind: p.kind, phone: due.phone ?? '', postal: due.postal ?? '', ...page }) : { result: 'unreadable' }) });
}
fs.writeFileSync(process.env.OUT, JSON.stringify(found));
console.log(`::notice title=listing check::${found.length} pages read, ${found.filter((f) => f.result === 'unreadable').length} left to the agent`);
