import https from 'node:https';
import http from 'node:http';
import { lookup } from 'node:dns';
import type { LookupFunction } from 'node:net';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { MAX_REDIRECTS, privateHost } from '@/features/calendar/sync-run';
import { readContactPage } from '@/features/outreach/check';

// REQ-1562 (8015): the site reads the page an agent named for a business, before any letter. The address comes from an agent
// that reads the open web, so the read can reach public web servers only: the name is checked, and so is every address it
// resolves to at the moment of the connection (a name that points inside our own server is refused), again on each redirect.
const SR = { role: 'service_role' as const };
const MAX_BYTES = 2_000_000;
const ipUrl = (ip: string) => `http://${ip.includes(':') ? `[${ip}]` : ip}/`;
const publicLookup: LookupFunction = (host, opts, cb) => {
  lookup(host, { ...opts, all: true }, (err, found) => {
    if (err) return cb(err, '', 4);
    const list = found as Array<{ address: string; family: number }>;
    if (!list.length || list.some((a) => privateHost(ipUrl(a.address)))) return cb(Object.assign(new Error('not a public address'), { code: 'EACCES' }), '', 4);
    if ((opts as { all?: boolean }).all) return (cb as unknown as (e: null, a: typeof list) => void)(null, list);
    return cb(null, list[0]!.address, list[0]!.family);
  });
};

function get(url: string): Promise<{ status: number; location: string | null; html: string }> {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = (u.protocol === 'https:' ? https : http).get(u, { lookup: publicLookup, signal: AbortSignal.timeout(15_000),
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; contact page check)', accept: 'text/html', 'accept-encoding': 'identity' } }, (res) => {
      const status = res.statusCode ?? 0, location = res.headers.location ?? null;
      if (location || !/html|text\/plain/i.test(res.headers['content-type'] ?? '')) { res.destroy(); resolve({ status, location, html: '' }); return; }
      const parts: Buffer[] = []; let n = 0;
      const done = () => resolve({ status, location: null, html: Buffer.concat(parts).toString('utf8') });
      res.on('data', (b: Buffer) => { parts.push(b); n += b.length; if (n > MAX_BYTES) { done(); res.destroy(); } });
      res.on('end', done); res.on('error', reject);
    });
    req.on('error', reject);
  });
}

export async function readPublicPage(start: string): Promise<{ url: string; html: string } | null> {
  let url = start;
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    if (!/^https?:\/\//i.test(url) || privateHost(url) || new URL(url).port) return null;
    const r = await get(url);
    if (r.location && r.status >= 300 && r.status < 400) { url = new URL(r.location, url).href; continue; }
    return r.status === 200 && r.html ? { url, html: r.html } : null;
  }
  return null;
}

/** One tick: the pages that wait for a check, then what may be sent now (the database decides: switch, hours, daily number). */
export async function runOutreach(): Promise<{ checked: number; sent: number }> {
  const due = ((await rpc('server_outreach_due', {}, SR)) as unknown as Array<{ id: string; url: string; email: string; organization: string; person: string | null }> | null) ?? [];
  for (const c of due) {
    try {
      const page = await readPublicPage(c.url).catch(() => null);
      await rpc('server_outreach_checked', { p: { id: c.id, read: !!page, ...(page ? { url: page.url, ...readContactPage(page.html, c) } : {}) } as unknown as Json }, SR);
    } catch (e) { console.error('outreach page check', e instanceof Error ? e.message.slice(0, 200) : 'failed'); }
  }
  const r = (await rpc('server_outreach_run', {}, SR)) as unknown as { sent?: number } | null;
  return { checked: due.length, sent: r?.sent ?? 0 };
}
