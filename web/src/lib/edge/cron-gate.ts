// The five-minute cron tick (custom-worker.ts scheduled) asks the database first whether the listing pipeline or the
// search job has anything to do (public.server_jobs_due, migration 0076): one small call from the Worker entry instead
// of loading the app (about a second of CPU on a fresh isolate) for a tick with nothing to do. Any doubt (no service
// key, the function missing, an error) runs both, as before. No imports: it runs in the Worker entry and in Node.

export interface JobsDue { /** r37 (2303) */ meet?: boolean; /** r42 (2640): the day's Search Console sync */ gsc?: boolean; /** REQ-1173 (7220): the daily reply channel check */ reply_probe?: boolean; /** REQ-1408 (7777): the daily check of the payment pages */ payment_page?: boolean; /** REQ-1282 (7401): a renter's ID waits for its check */ id_review?: boolean; listing: boolean; seo: boolean; pdf: boolean; phone: boolean; turo: boolean; agreements: boolean; reviews: boolean; crm: boolean; deposits: boolean; /** REQ-793 (6060): Airwallex payouts to send, follow or tell */ payouts?: boolean; /** REQ-1129 (6760): field staff cards to change at Airwallex or purchases to read */ staff_cards?: boolean; /** REQ-792 (6270): owner bank debits to send or follow */ owner_debit?: boolean; /** REQ-1446 (7846): money that passed its checklist, or waits for it */ money?: boolean; /** REQ-1554 (8004): our 407 bill to pay or follow */ bills?: boolean; /** REQ-1552 (8034): a ticket or notice waits to be read */ notices?: boolean; /** REQ-1562 (8015): outreach pages to check or letters to send */ outreach?: boolean; /** REQ-1468 (7867): an e-Transfer waits for the website AI */ etransfers?: boolean; ads: boolean; checked: boolean;
  /** 0380: an AI interview waits for a transcript, its scores, or its audio removed */
  interviews?: boolean;
  /** REQ-351 (5845): a booking with a Wallet pass changed: the passes are updated */
  wallet?: boolean;
  /** 1202: a car with no Black Book value waits for its AI value estimate */
  car_values?: boolean;
  /** 0324: the month's crawler guard is on (crawlers that are not search or answer crawlers keep to the crawl scope, bot-shield.ts keptToScope) */
  cpu_guard?: boolean;
  /** 1860: the month's Worker requests or CPU time passed the Program setting usage_cached_pct: vehicle and SEO pages from their kept copies only */
  cached_only?: boolean;
  /** R23: the search scope is Core (crawlers kept to the crawl scope at the edge, bot-shield.ts shield) */
  search_core?: boolean;
  /** 2350: a place region outside Canada is on (the Worker then leaves US and Mexican place pages to the app). */
  place_foreign?: boolean;
  /** 2402: the place regions that are on (app.place_market_mask), for the edge 404 of the place pages of the others */
  place_market?: number;
  /** 2402: the oldest model year with vehicle pages (Program setting vpage_min_year), for the edge 404 of older years */
  vpage_min_year?: number }

export async function jobsToRun(env: Record<string, unknown>, f: typeof fetch = fetch): Promise<JobsDue> {
  // reviews (the Google reviews sync, 0146) only when the database says so: it calls Google's API
  const all: JobsDue = { listing: true, seo: true, pdf: true, phone: true, turo: true, agreements: true, reviews: false, crm: true, deposits: true, ads: false, interviews: true, checked: false };
  const url = env.NEXT_PUBLIC_SUPABASE_URL, key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (env.DATA_BACKEND !== 'supabase' || typeof url !== 'string' || typeof key !== 'string' || !url || !key) return all;
  try {
    const r = await f(`${url.replace(/\/$/, '')}/rest/v1/rpc/server_jobs_due`, {
      method: 'POST', headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: '{}',
      signal: AbortSignal.timeout(5000)
    });
    if (!r.ok) return all;
    const d = (await r.json()) as { listing?: unknown; seo?: unknown; pdf?: unknown; phone?: unknown; turo?: unknown; agreements?: unknown; reviews?: unknown; meet?: unknown; gsc?: unknown; reply_probe?: unknown; payment_page?: unknown; id_review?: unknown; crm?: unknown; deposits?: unknown; payouts?: unknown; staff_cards?: unknown; owner_debit?: unknown; money?: unknown; bills?: unknown; notices?: unknown; etransfers?: unknown; outreach?: unknown; ads?: unknown; interviews?: unknown; wallet?: unknown; car_values?: unknown; cpu_guard?: unknown; cached_only?: unknown; search_scope?: unknown; place_foreign?: unknown; place_market?: unknown; vpage_min_year?: unknown } | null;
    if (!d || typeof d !== 'object') return all;
    // pdf: the signed copies waiting (0077); phone: texts and call summaries due (0085); turo: Turo emails waiting for
    // their car to match again (0088)
    // agreements: confirmed bookings still without their rental agreement (0139); reviews: the Google reviews sync,
    // connected and not run for 6 hours (0146); crm: a partner CRM link due a sync (0147); deposits: a card hold to capture
    // before it lapses, a money step waiting for Stripe, or the day's balance follow-up (0155; run when in doubt: money);
    // ads: the posted ads, the week's social drafts and Meta publishing (0167), only when the database says so
    return { listing: d.listing !== false, seo: d.seo !== false, pdf: d.pdf !== false, phone: d.phone !== false, turo: d.turo === true, agreements: d.agreements !== false, reviews: d.reviews === true, ...(d.meet === true ? { meet: true } : {}), ...(d.gsc === true ? { gsc: true } : {}), ...(d.reply_probe === true ? { reply_probe: true } : {}), ...(d.payment_page === true ? { payment_page: true } : {}), ...(d.id_review === true ? { id_review: true } : {}), crm: d.crm === true, deposits: d.deposits !== false, ...(d.payouts === true ? { payouts: true } : {}), ...(d.staff_cards === true ? { staff_cards: true } : {}), ...(d.owner_debit === true ? { owner_debit: true } : {}), ...(d.money === true ? { money: true } : {}), ...(d.bills === true ? { bills: true } : {}), ...(d.notices === true ? { notices: true } : {}), ...(d.etransfers === true ? { etransfers: true } : {}), ...(d.outreach === true ? { outreach: true } : {}), ads: d.ads === true, interviews: d.interviews === true, ...(d.wallet === true ? { wallet: true } : {}), car_values: d.car_values === true, cpu_guard: d.cpu_guard === true, cached_only: d.cached_only === true, search_core: d.search_scope === 'core', place_foreign: d.place_foreign === true,
      ...(Number.isInteger(d.place_market) && (d.place_market as number) >= 0 ? { place_market: d.place_market as number } : {}),
      ...(Number.isInteger(d.vpage_min_year) && (d.vpage_min_year as number) > 0 ? { vpage_min_year: d.vpage_min_year as number } : {}), checked: true };
  } catch {
    return all;
  }
}

// Phone and browser alerts (migration 0300): asked only when the Worker has the VAPID keys or (0390, the store app) the
// Firebase service account, so a site without either makes no extra call; the database is asked only about the kinds
// this Worker can send. Any doubt (an error, no answer) sends: the job asks the database again and does nothing when idle.
export function pushKindsOf(env: Record<string, unknown>): string[] {
  const has = (k: string) => typeof env[k] === 'string' && (env[k] as string).trim() !== '';
  return [...(has('VAPID_PUBLIC_KEY') && has('VAPID_PRIVATE_KEY') ? ['web'] : []), ...(has('FCM_SERVICE_ACCOUNT') ? ['fcm'] : [])];
}

export async function pushWaiting(env: Record<string, unknown>, f: typeof fetch = fetch): Promise<boolean> {
  const kinds = pushKindsOf(env);
  if (!kinds.length) return false;
  const url = env.NEXT_PUBLIC_SUPABASE_URL, key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (env.DATA_BACKEND !== 'supabase' || typeof url !== 'string' || typeof key !== 'string' || !url || !key) return true;
  try {
    const r = await f(`${url.replace(/\/$/, '')}/rest/v1/rpc/server_push_waiting`, {
      method: 'POST', headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ p_kinds: kinds }),
      signal: AbortSignal.timeout(5000)
    });
    if (!r.ok) return true;
    return (await r.json()) !== false;
  } catch {
    return true;
  }
}
