import 'server-only';
import type { CarCard, PageBlock, PageLink } from '@/features/mobile-api/contract';
import { depthBoard } from '@/features/seo/board';
import type { DepthText } from '@/features/seo/depth';
import { getReviews } from '@/features/seo/SiteReviews';
import { pickSimilar } from '@/features/seo/steer';
import type { ShellProps } from '@/features/seo/Shell';
import { getSeoLinks } from '@/features/seo/data';
import { napAddress } from '@/features/seo/business';
import { businessInfoRows, coreLinks, CORE_PLACES, CORE_USES, type BusinessInfoIn } from '@/features/seo/landing-ld';
import { KIT_ICON } from '@/features/kit/KitText';
import type { KitSection } from '@/features/kit';
import type { ServiceKey } from '@/features/services/catalog';
import { promo } from './seo-b/kit';
import { requestHref } from '@/features/vehicles/parts';
import { SEO_WORDS as W, type TrustLine } from '@/features/site-pages/seo-copy';
import { photoUrl } from '@/lib/photo';
import { getFacts, getSettings, getTokensLite } from '@/lib/site';
import type { CarRow } from '@/lib/types';

// REQ-844 slice 1, group A: the blocks every search page shares (the cars, the trust band, the data board, the reviews, the
// business facts, the services, the closing band), built from the same reads and words as the website's components
// (seo/Shell.tsx, seo/ReadyCars.tsx, seo/Depth.tsx, seo/SiteReviews.tsx, seo/BusinessInfo.tsx, services/ServicePromo.tsx).

type Faq = Array<{ question: string; answer: string }>;
const link = (l: { href: string; label: string }): PageLink => ({ label: l.label, to: l.href });

/** A car of the site as the app's car card (the same fields as the mobile API's fleet). */
export const carCard = (c: CarRow): CarCard => ({ vehicle_id: c.vehicle_id, slug: c.slug, year: c.year, make: c.make, model: c.model, trim: c.trim, classes: c.classes, seats: c.seats,
  transmission: c.transmission, fuel: c.fuel, colour: c.colour, daily_rate_cents: c.daily_rate_cents, insurance_included: !!c.insurance_included,
  cover: c.cover ? { url: photoUrl(c.cover.path), alt: c.cover.alt, width: c.cover.width ?? null, height: c.cover.height ?? null } : null });

const request = (want: string, title: string = W.requestH, body = W.requestP(want), label: string = W.requestBtn) => ({ title, body, label, to: requestHref(want) });

/** A page's own cars (a grid on the website), with the way to every car. */
export function ownCars(title: string, cars: CarRow[], lead?: string, n = 12): PageBlock {
  return { t: 'seoCars', title, ...(lead ? { lead } : {}), cars: cars.slice(0, n).map(carCard), more: { label: W.seeEvery, to: '/cars' } };
}
/** ReadyCars: a page with no cars of its own shows the closest cars ready to book now and "Request this exact car". */
export function readyCars(title: string, fleet: CarRow[], want: string, pageKey: string, lead?: string, more = false): PageBlock {
  const ready = pickSimilar([...fleet].sort((a, b) => a.daily_rate_cents - b.daily_rate_cents), 6, pageKey);
  return { t: 'seoCars', title, ...(lead ? { lead } : {}), ...(ready.length ? { ready: W.readyLead } : {}), cars: ready.map(carCard), request: request(want), ...(more ? { more: { label: W.seeEvery, to: '/cars' } } : {}) };
}
export const requestBox = request;

export const trust = (items: readonly TrustLine[]): PageBlock => ({ t: 'trust', items: items.map(([icon, text]) => ({ icon, text })) });

/** The depth sections as the data board (REQ-815). */
export function board(d: DepthText | null | undefined, head?: { kicker?: string; title?: string; lead?: string }): PageBlock[] {
  if (!d?.sections.length) return [];
  const b = depthBoard(d);
  return [{ t: 'board', ...head, glance: b.glance.map((x) => ({ value: x.value, ...(x.unit ? { unit: x.unit } : {}), label: x.label, icon: x.icon, ...(typeof x.meter === 'number' ? { meter: x.meter } : {}) })),
    gauge: b.score, sources: b.sources.map(([k, v]) => [k, v.join(', ')] as [string, string]),
    cards: b.cards.map((c) => ({ id: c.id, heading: c.title, ...(c.pre ? { pre: c.pre } : {}), icon: c.icon, ...(c.s.gauge ? { gauge: c.s.gauge } : {}),
      ...(c.stats.length ? { stats: c.stats.map((x) => ({ value: x.value, ...(x.unit ? { unit: x.unit } : {}), label: x.label, icon: x.icon, ...(typeof x.meter === 'number' ? { meter: x.meter } : {}) })) } : {}),
      ...(c.specs.length ? { specs: c.specs.map((r) => [r[0] ?? '', r[1] ?? ''] as [string, string]) } : {}),
      ...(c.chart ? { chart: { caption: c.chart.caption, bars: c.chart.bars, max: c.chart.max ?? Math.max(...c.chart.bars.map((x) => x.value), 0), years: c.chart.bars.length >= 4 && c.chart.bars.every((x) => /^\d{4}$/.test(x.label)) } } : {}),
      ...(c.swatches.length ? { swatches: c.swatches } : {}),
      ...(c.timeline.length ? { timeline: c.timeline.map((x) => ({ ...(x.when ? { when: x.when } : {}), title: x.title, ...(x.sub ? { sub: x.sub } : {}), ...(x.href ? { to: x.href } : {}) })) } : {}),
      ...(c.table ? { table: c.table, tableBelow: c.tableBelow } : {}), ...(c.lead ? { lead: c.lead } : {}), ...(c.more.length ? { more: c.more } : {}),
      ...(c.s.links?.length ? { links: c.s.links.map(link) } : {}),
      ...(c.s.tool?.kind === 'luggage' ? { luggage: { litres: c.s.tool.litres, name: c.s.heading.replace(/: luggage space$/, '') } } : {}) })) }];
}
/** The writing kit's sections as cards (features/kit/KitText.tsx). */
export function kitCards(sections: KitSection[]): PageBlock[] {
  if (!sections.length) return [];
  return [{ t: 'board', cards: sections.map((s) => { const [lead, ...more] = s.paras; return { id: `kit-${s.id}`, heading: s.heading, icon: KIT_ICON[s.id] ?? 'sparkle', ...(lead ? { lead } : {}), ...(more.length ? { more } : {}) }; }) }];
}

/** SiteReviews: the fleet's reviews, each with where we received it; nothing when there is none. */
export async function reviews(): Promise<PageBlock[]> {
  const s = await getReviews(null);
  if (!s || !s.count) return [];
  const month = (m: string) => new Intl.DateTimeFormat('en-CA', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(m));
  return [{ t: 'h', text: W.reviewsH }, { t: 'p', text: W.reviewsLead(s.count, s.average), tone: 'small' },
    { t: 'reviews', empty: '', items: s.items.slice(0, 8).map((r) => ({ rating: r.rating, title: r.title, body: r.body, by: r.name ?? 'A renter',
      meta: [month(r.month), s.scope === 'fleet' ? r.vehicle_label : null, r.source_label, r.rewarded ? 'Received reward points' : null].filter(Boolean).join(', '), reply: r.reply })) }];
}

/** BusinessInfo: the business's facts, then the ways to rent and the core cities. */
export async function business(prices?: BusinessInfoIn['prices']): Promise<PageBlock[]> {
  const [s, f, t, links] = await Promise.all([getSettings(), getFacts().catch(() => null), getTokensLite().catch(() => null), getSeoLinks().catch(() => [])]);
  const rows = businessInfoRows({ name: s.business?.name || s.brand_name, address: napAddress(s).line, phone: s.phone_display, email: s.public_email,
    hours: s.opening_hours_text, serviceArea: s.service_area, minAge: f?.min_renter_age ?? null, licence: t?.licence || null,
    prices: prices ? { monthDays: t?.monthDays ?? null, hst: t?.hst ?? null, ...prices } : undefined });
  const uses = coreLinks(links, CORE_USES, 'use');
  const places = coreLinks(links, CORE_PLACES, 'location');
  return [{ t: 'facts', title: `About ${s.brand_name}`, rows },
    ...(uses.length ? [{ t: 'links', title: 'Ways to rent', items: [...uses.map((l) => ({ label: l.name, to: l.path })), { label: 'Requirements to rent', to: '/requirements' }] } as PageBlock] : []),
    ...(places.length ? [{ t: 'links', title: 'Car rental by city', items: places.map((l) => ({ label: `Car rental in ${l.name.replace(/ \(.*\)$/, '')}`, to: l.path })) } as PageBlock] : [])];
}

/** ServicePromo: the other services as cards with their line, price and link (seo-b/kit.ts promo, the one copy). */
export const services = (exclude: ServiceKey | readonly ServiceKey[] | null, pageKey: string): Promise<PageBlock[]> => promo(exclude, pageKey);

/** KitSticky: the phone's action at the foot of the screen. */
export const sticky = (x?: { title: string; sub?: string; cta: string; href: string } | null, fallback = '/cars'): PageBlock =>
  ({ t: 'sticky', title: x?.title ?? W.sticky.title, sub: x?.sub ?? W.sticky.sub, label: x?.cta ?? W.sticky.cta, to: x?.href ?? fallback });

export const answer = (lead: string, rows: Array<[string, string]>, updated?: string | null, title: string = W.answerH): PageBlock[] => [
  { t: 'h', text: title }, { t: 'p', text: lead, tone: 'lead' }, ...(rows.length ? [{ t: 'facts', rows } as PageBlock] : []),
  ...(updated && /^\d{4}-\d{2}-\d{2}/.test(updated) ? [{ t: 'p', text: `Updated ${new Date(`${updated.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' })}`, tone: 'small' } as PageBlock] : [])];
export const faqBlock = (items: Faq, title: string = W.questions): PageBlock[] => (items.length ? [{ t: 'faq', title, items }] : []);
export const linksBlock = (title: string, items: Array<{ href: string; label: string }>, chips = false): PageBlock[] => (items.length ? [{ t: 'links', title, items: items.map(link), ...(chips ? { chips } : {}) }] : []);
export const ctaBand = (h: string = W.ctaH, p: string = W.ctaP, btn: [string, string] = [W.ctaBtn, '/cars']): PageBlock => ({ t: 'cta', title: h, body: p, label: btn[0], to: btn[1], tone: 'red' });

/** SeoShell (events, airports and the other release 36 families) as blocks. */
export async function shellBlocks(x: ShellProps, extra: PageBlock[] = []): Promise<PageBlock[]> {
  const [rv, sv] = await Promise.all([reviews(), x.lang ? Promise.resolve([]) : services(x.service ?? null, x.path)]);
  const cars: PageBlock[] = !x.cars ? [] : x.cars.length > 0 && x.want === undefined ? [ownCars(x.carsTitle ?? W.carsReady, x.cars, undefined, 9)] : [readyCars(x.carsTitle ?? W.carsReady, x.cars, x.want ?? 'the car you need', x.path)];
  return [
    ...(x.facts?.length ? [{ t: 'facts', rows: x.facts, dark: true } as PageBlock] : []),
    ...(cars.length ? [{ t: 'anchor', id: 'cars' } as PageBlock] : []), ...cars,
    ...(x.lang ? [] : [trust(W.trustRent)]),
    ...extra,
    ...board(x.depth),
    ...rv,
    ...faqBlock(x.faq ?? []),
    ...linksBlock(x.linksTitle ?? W.related, x.links ?? []),
    ...sv,
    ctaBand(x.cta?.h, x.cta?.p),
    ...(x.sticky !== null && !x.lang ? [sticky(x.sticky, x.cars ? '#cars' : '/cars')] : [])
  ];
}
