import 'server-only';
import { createHash } from 'node:crypto';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { siteUrl } from '@/lib/site';
import { internalUrl } from '@/lib/platform/runtime';
import { checkPaymentPage, PAYMENT_PAGES } from '@/lib/security/payment-page';
import { AIRWALLEX_JS } from '@/integrations/payments/airwallex-token';

// REQ-1408 (7777): reads the payment pages from outside, through Cloudflare, as a payer's browser gets them, and compares them
// with what this release sends: the security headers, every script in the page, and each script file with the build's own copy.
// Airwallex's script changes without notice, so its fingerprint is kept with each check and is not an alarm by itself.
const SR = { role: 'service_role' as const };
const AGENT = { 'user-agent': 'CarmaCarsSelfCheck/1.0', 'cache-control': 'no-cache' };

export interface PaymentPageResult { changed: string[]; unread: string[]; scripts: number; provider_sha: string | null }

async function read(url: string): Promise<Response | string> {
  try {
    const r = await fetch(url, { headers: AGENT, redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(20_000) });
    return r.status === 200 ? r : `answered ${r.status}`;
  } catch { return 'did not answer'; }
}

async function fingerprint(url: string): Promise<{ sha: string } | { why: string }> {
  const r = await read(url);
  if (typeof r === 'string') return { why: r };
  try { return { sha: createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex') }; } catch { return { why: 'stopped half way' }; }
}

export async function runPaymentPageCheck(): Promise<PaymentPageResult> {
  const base = siteUrl().replace(/\/$/, '');
  const db = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const origin = db ? new URL(db).origin : null;
  const connect = origin && !origin.endsWith('.supabase.co') ? [origin] : [];
  const changed: string[] = [], unread: string[] = [], files = new Set<string>();
  let scripts = 0;
  for (const path of PAYMENT_PAGES) {
    const r = await read(base + path);
    if (typeof r === 'string') { unread.push(`${path} ${r}`); continue; }
    const c = await checkPaymentPage({ path, headers: r.headers, html: await r.text() }, connect);
    changed.push(...c.changed);
    c.files.forEach((f) => files.add(f));
    scripts += c.scripts;
  }
  for (const f of files) {
    const [served, built] = await Promise.all([fingerprint(base + f), fingerprint(internalUrl(base + f))]);
    if ('why' in served) unread.push(`${f} ${served.why}`);
    else if ('why' in built) unread.push(`${f}: the build's own copy ${built.why}`);
    else if (served.sha !== built.sha) changed.push(`${f} is not the file we released`);
  }
  const provider = await fingerprint(AIRWALLEX_JS);
  if ('why' in provider) unread.push(`Airwallex's script ${provider.why}`);
  const result = { changed, unread, scripts, provider_sha: 'sha' in provider ? provider.sha : null };
  await rpc('server_payment_page_record', { p: result as unknown as Json }, SR);
  return result;
}
