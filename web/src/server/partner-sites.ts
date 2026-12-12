import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { caught } from '@/server/caught';
import { fetchFeed, importPhotos, publicHttps } from '@/server/partner-crm';
import { runNeedsLog } from '@/features/partner-site/run-log';
import { importRow, planSite, siteCars, type FleetCar, type ShopifyProduct } from '@/features/partner-site/shopify';

// Partner websites as a source of cars and photos (migration 5702, REQ-706). Once a day per partner with a site_kind: a Shopify
// store's collections are read and the cars not on file are added (the same add path as a price sheet); then the photos still to
// copy (their site's, or the addresses staff listed) go into the public bucket, 120 a run, by the CRM job's own photo copier.
// A run that fills its 24 leaves the site due, so the next tick carries on.
const SR = { role: 'service_role' as const };
const PHOTOS_PER_RUN = 120;
const ADD_CHUNK = 1;

type Site = { id: string; name: string; site_url: string; kind: 'shopify' | 'static' };

async function json<T>(url: string): Promise<T> {
  return JSON.parse(await fetchFeed(url)) as T;
}

/** Every rental collection of a Shopify store with its products. */
async function readShopify(base: string): Promise<Array<{ handle: string; products: ShopifyProduct[] }>> {
  const root = publicHttps(base);
  if (!root) throw new Error('The site address is not a public https address');
  const { collections } = await json<{ collections?: Array<{ handle?: string }> }>(`${root.origin}/collections.json?limit=250`);
  const out: Array<{ handle: string; products: ShopifyProduct[] }> = [];
  for (const c of (collections ?? []).slice(0, 40)) {
    const handle = String(c.handle ?? '');
    if (!/^[a-z0-9-]+$/.test(handle)) continue;
    const { products } = await json<{ products?: ShopifyProduct[] }>(`${root.origin}/collections/${handle}/products.json?limit=250`);
    out.push({ handle, products: products ?? [] });
  }
  return out;
}

async function runSite(site: Site): Promise<{ added: number; copied: number; failed: number; ambiguous: number; done: boolean }> {
  let given: Array<{ vehicle_id: string; urls: string[] }> = [];
  let added = 0, ambiguous = 0;
  if (site.kind === 'shopify') {
    const cars = siteCars(await readShopify(site.site_url));
    const fleet = (await rpc('server_partner_site_vehicles', { p_partner: site.id }, SR)) as unknown as FleetCar[];
    const plan = planSite(cars, fleet);
    ambiguous = plan.ambiguous.length;
    // REQ-1059: a tie is a person's choice: one Admin To do per partner names the cars (closed by itself once none is left)
    await rpc('server_partner_site_ambiguous' as never, { p_partner: site.id, p_titles: plan.ambiguous } as never, SR).catch(caught('/api/jobs/partner-crm', `partner site ${site.name}: the To do for cars that match two`, null));
    given = plan.matches;
    // a few cars a call: each car runs the whole add path, and all of them in one statement ran past the database's statement
    // timeout (Dec 6: "canceling statement due to statement timeout" every run, no car added). A chunk that fails keeps the earlier ones.
    for (let i = 0; i < plan.create.length; i += ADD_CHUNK) {
      const chunk = plan.create.slice(i, i + ADD_CHUNK);
      const made = (await rpc('server_partner_site_add', { p: { partner: site.id, cars: chunk.map((c) => importRow(c)) } as unknown as Json }, SR)) as unknown as Array<{ sheet: string; id: string }>;
      added += made.length;
      for (const c of chunk) {
        const id = made.find((m) => m.sheet.toLowerCase() === c.title.toLowerCase())?.id;
        if (id && c.photos.length) given.push({ vehicle_id: id, urls: c.photos });
      }
    }
  }
  const todo = (await rpc('server_partner_photo_todo', { p: given as unknown as Json }, SR)) as unknown as Array<{ vehicle_id: string; urls: string[] }>;
  const r = await importPhotos(todo, PHOTOS_PER_RUN);
  const done = r.copied + r.failed < PHOTOS_PER_RUN;
  if (done) await rpc('server_partner_site_done', { p_partner: site.id }, SR);
  return { added, ...r, ambiguous, done };
}

/** The sites due (the CRM job calls this on its tick). One site's failure never stops the next. */
export async function runDuePartnerSites(): Promise<Array<{ name: string; ok: boolean; error?: string; added?: number; copied?: number; failed?: number; ambiguous?: number; done?: boolean }>> {
  const due = (await rpc('server_partner_sites_due', {}, SR)) as unknown as Site[];
  const out: Awaited<ReturnType<typeof runDuePartnerSites>> = [];
  for (const s of due ?? []) {
    try {
      const r = await runSite(s);
      out.push({ name: s.name, ok: true, ...r });
      // REQ-910, REQ-1059: only a run with failed photos goes to the site's errors (ambiguous cars are an Admin To do, above)
      if (runNeedsLog(r)) caught('/api/jobs/partner-crm', `partner site ${s.name} ran: added ${r.added}, photos ${r.copied}, failed ${r.failed}, ambiguous ${r.ambiguous}, done ${r.done}`, null)(new Error('partial run'));
    } catch (e) {
      out.push({ name: s.name, ok: false, error: (e instanceof Error ? e.message : String(e)).slice(0, 300) });
      caught('/api/jobs/partner-crm', `partner site ${s.name} failed`, null)(e);
    }
  }
  return out;
}

