import 'server-only';
import { createHash } from 'node:crypto';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { siteUrl } from '@/lib/site';
import { deploymentId, internalUrl } from '@/lib/platform/runtime';
import { checkPaymentPage, PAYMENT_PAGES } from '@/lib/security/payment-page';
import { AIRWALLEX_JS } from '@/integrations/payments/airwallex-token';

// REQ-1408 (7777): reads the payment pages from outside, through Cloudflare, as a payer's browser gets them, and compares them
// with what this release sends: the security headers, every script in the page, and each script file with the server's own copy.
// The fingerprints are kept, and 7777 compares each file with the last good check: a file of one name never changes.
// Airwallex's script changes without notice, so its fingerprint is kept with each check and is not an alarm by itself.
const SR = { role: 'service_role' as const };
const AGENT = { 'user-agent': 'CarmaCarsSelfCheck/1.0', 'cache-control': 'no-cache' };

export interface PaymentPageResult { changed: string[]; unread: string[]; scripts: number; provider_sha: string | null; files: Record<string, string>; release: string | null }

async function read(url: string): Promise<{ headers: Headers; body: Buffer } | string> {
  try {
    const r = await fetch(url, { headers: AGENT, redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(20_000) });
    return r.status === 200 ? { headers: r.headers, body: Buffer.from(await r.arrayBuffer()) } : `answered ${r.status}`;
  } catch { return 'did not answer'; }
}

async function fingerprint(url: string): Promise<{ sha: string; body: Buffer } | { why: string }> {
  const r = await read(url);
  return typeof r === 'string' ? { why: r } : { sha: createHash('sha256').update(r.body).digest('hex'), body: r.body };
}

async function readAll(): Promise<PaymentPageResult> {
  const base = siteUrl().replace(/\/$/, '');
  const db = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const origin = db ? new URL(db).origin : null;
  const connect = origin && !origin.endsWith('.supabase.co') ? [origin] : [];
  const changed: string[] = [], unread: string[] = [], files = new Set<string>();
  let scripts = 0;
  for (const path of PAYMENT_PAGES) {
    const r = await read(base + path);
    if (typeof r === 'string') { unread.push(`${path} ${r}`); continue; }
    const c = await checkPaymentPage({ path, headers: r.headers, html: r.body.toString('utf8') }, connect);
    changed.push(...c.changed);
    c.files.forEach((f) => files.add(f));
    scripts += c.scripts;
  }
  const shas: Record<string, string> = {};
  let loader = false;
  for (const f of files) {
    const [served, built] = await Promise.all([fingerprint(base + f), fingerprint(internalUrl(base + f))]);
    if ('why' in served) unread.push(`${f} ${served.why}`);
    else if ('why' in built) unread.push(`${f}: the server's own copy ${built.why}`);
    else if (served.sha !== built.sha) changed.push(`${f} is not the file our server sends`);
    else { shas[f] = served.sha; loader ||= served.body.includes(AIRWALLEX_JS); }
  }
  if (!loader && !unread.length) unread.push('the script that opens the card form is not among the files read');
  const provider = await fingerprint(AIRWALLEX_JS);
  if ('why' in provider) unread.push(`Airwallex's script ${provider.why}`);
  return { changed, unread, scripts, provider_sha: 'sha' in provider ? provider.sha : null, files: shas, release: await deploymentId() };
}

export async function runPaymentPageCheck(): Promise<PaymentPageResult> {
  let result = await readAll();
  // a release going live swaps the pages under the check: a difference counts only when it is still there a minute later
  // (a second read that fails leaves the first one standing)
  if (result.changed.length) { await new Promise((done) => setTimeout(done, 60_000)); const again = await readAll(); if (again.changed.length || !again.unread.length) result = again; }
  await rpc('server_payment_page_record', { p: result as unknown as Json }, SR);
  return result;
}
