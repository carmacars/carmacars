import { after } from 'next/server';
import { gscExchange, runGscSyncNow } from '@/server/gsc/google';
import { googleCallback } from '@/server/google-callback';

// Google's answer to "Connect Google Search Console" (migration 2640). The first sync starts right after the answer (else
// the next five-minute tick runs it). Errors come back to Marketing > SEO as a word.
export const dynamic = 'force-dynamic';

export function GET(req: Request) {
  return googleCallback(req, {
    cookie: 'cc-gsc', path: 'search-console', purpose: 'google-search-console', page: '/admin/marketing/seo', param: 'gsc', op: 'gsc_connect', exchange: (c) => gscExchange(c),
    connected: () => { try { after(async () => { await runGscSyncNow().catch(() => undefined); }); } catch { /* the next tick runs it */ } },
  });
}
