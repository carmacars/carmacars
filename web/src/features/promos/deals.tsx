import 'server-only';
import { cache } from 'react';
import { notFound } from 'next/navigation';
import { rpc } from '@/lib/db/repo';
import { SeoShell, type ShellProps } from '@/features/seo/Shell';
import { seoMeta } from '@/features/seo/meta';
import { getClasses, getFleet, getSettings } from '@/lib/site';
import { dealCopy, dealDay, type Deal } from './deal-copy';

// The deal pages (REQ-669, migration 5823): /deals and /deals/<slug>, one for each promo on the promo calendar that is
// scheduled or live. The offer, the dates and the code come from the promo's own row; a promo still missing a setting has
// no page. Plain answers first (search engines and answer engines read them), then the cars ready to book.
export const getDeals = cache(async (): Promise<Deal[]> => { try { return ((await rpc('promo_deals', {})) ?? []) as unknown as Deal[]; } catch { return []; } });
const getDeal = cache(async (slug: string): Promise<Deal | null> => {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return null;
  try { return ((await rpc('promo_deal', { p_slug: slug })) ?? null) as unknown as Deal | null; } catch { return null; }
});

export async function dealMeta(slug: string) {
  const [x, s] = await Promise.all([getDeal(slug), getSettings()]);
  if (!x) return {};
  const c = dealCopy(x, s.brand_name);
  return seoMeta({ title: c.title, description: c.description, path: `/deals/${x.slug}` });
}

/** A deal page's shell (the website's page and the app's native page, REQ-844); null for a slug that is no deal. */
export async function dealShell(slug: string): Promise<ShellProps | null> {
  const x = await getDeal(slug);
  if (!x) return null;
  const [s, fleet, classes, all] = await Promise.all([getSettings(), getFleet().catch(() => []), getClasses(), getDeals()]);
  const c = dealCopy(x, s.brand_name);
  const path = `/deals/${x.slug}`;
  const ld = { '@type': 'Offer', name: c.h1, description: c.description, url: path, availabilityEnds: x.ends_on, ...(x.code ? { priceSpecification: { '@type': 'PriceSpecification', description: c.lead[0] } } : {}),
    seller: { '@type': 'AutoRental', name: s.brand_name } };
  return { path, testId: 'deal', trail: [['Home', '/'], ['Deals', '/deals'], [x.name]], h1: c.h1, lead: c.lead,
    facts: [['Offer', x.offer], ['Code', x.code ?? 'Opens soon'], ['Ends', dealDay(x.ends_on)], ...(x.event ? [['Venue', x.event.venue] as [string, string]] : [])],
    cars: fleet, labels: Object.fromEntries(classes.map((k) => [k.code, k.label])), faq: c.faq, ld: [ld],
    links: all.filter((y) => y.slug !== x.slug).map((y) => ({ href: `/deals/${y.slug}`, label: `${y.name}: ${y.offer}` })), linksTitle: 'More deals' };
}
export async function DealPage({ slug }: { slug: string }) {
  const x = await dealShell(slug);
  if (!x) notFound();
  return <SeoShell {...x} />;
}

/** The deals hub's shell (the website's page and the app's native page). */
export async function dealsHubShell(): Promise<ShellProps> {
  const [all, s] = await Promise.all([getDeals(), getSettings()]);
  return { path: '/deals', testId: 'deals', trail: [['Home', '/'], ['Deals']], h1: 'Car rental deals in Toronto',
    lead: [all.length ? `${s.brand_name} promos for the holidays, sales and GTA events coming up. Each has a code for the request form.` : `No promo is running right now. ${s.brand_name} runs one for every holiday, sale and major GTA event: check back, or see the cars and their prices now.`],
    links: all.map((y) => ({ href: `/deals/${y.slug}`, label: `${y.name}: ${y.offer}${y.code ? `, code ${y.code}` : ''}` })), linksTitle: 'Deals' };
}
export async function DealsHub() { return <SeoShell {...await dealsHubShell()} />; }
