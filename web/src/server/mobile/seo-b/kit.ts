import 'server-only';
import type { PageBlock, Photo } from '@/features/mobile-api/contract';
import type { BDepthSection } from '@/features/mobile-api/routes-pages';
import { photoUrl } from '@/lib/photo';
import { siteUrl } from '@/lib/site';
import { promoCards, type ServiceKey } from '@/features/services/catalog';
import { getServiceFacts } from '@/features/services/data';
import { getReviews } from '@/features/seo/SiteReviews';
import type { DepthText } from '@/features/seo/depth';
import { largest, sizePath, type GenericPhoto } from '@/features/vehicles/stock-photos';
import { requestHref } from '@/features/vehicles/parts';

// REQ-844 slice 1, pages B: the parts many public pages share (the site's components, as page blocks), with the words those
// components use. Each function mirrors one component: ServicePromo, SiteReviews, ReadyCars, DepthSections, AnswerBlock.

/** A licensed stock photo (features/vehicles/photo.tsx StockFigure) as the app's photo. */
export function stockPhoto(p: GenericPhoto | null, alt?: string | null): Photo | null {
  if (!p) return null;
  const w = p.sizes.includes(1280) ? 1280 : largest(p);
  return { url: photoUrl(sizePath(p, w)), alt: alt ?? p.alt, width: w, height: Math.round((w * p.height) / p.width) };
}

/** features/services/ServicePromo.tsx: the other services as cards. Nothing when the read fails. */
// REQ-076: a language page passes `names` (the translated offer names): the names as links, in its language.
export async function promo(exclude: ServiceKey | readonly ServiceKey[] | null, pageKey: string, title = 'More from CarmaCars', n = 10, names?: Partial<Record<ServiceKey, string>>): Promise<PageBlock[]> {
  const f = await getServiceFacts().catch(() => null);
  if (!f) return [];
  const cards = promoCards(f, exclude, pageKey, n).filter((c) => !names || names[c.key]);
  if (!cards.length) return [];
  if (names) return [{ t: 'links', title, items: cards.map((c) => ({ label: names[c.key]!, to: c.href })) }];
  return [{ t: 'b-promo', title: title.replace('CarmaCars', f.brand), lead: 'Renting a car is one of the things we do.', link: { label: 'See every service', to: '/services' },
    cards: cards.map((c) => ({ title: c.title, line: c.line, fact: c.fact, to: c.href, go: c.go, ...(c.feature ? { feature: true } : {}) })) }];
}

const month = (m: string) => new Intl.DateTimeFormat('en-CA', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(m));
/** features/seo/SiteReviews.tsx: the fleet's reviews; nothing with no review. */
export async function siteReviews(): Promise<PageBlock[]> {
  const s = await getReviews(null);
  if (!s || !s.count) return [];
  return [{ t: 'h', text: 'What renters say' },
    { t: 'p', tone: 'small', text: `${s.count} ${s.count === 1 ? 'review' : 'reviews'} from CarmaCars renters${s.average !== null ? `, ${s.average} out of 5 on average` : ''}, each with where we received it.` },
    { t: 'reviews', empty: '', items: s.items.slice(0, 8).map((r) => ({ rating: r.rating, title: r.title, body: r.body, by: r.name ?? 'A renter',
      meta: [month(r.month), s.scope === 'fleet' ? r.vehicle_label : null, r.source_label, r.rewarded ? 'Received reward points' : null].filter(Boolean).join(', '), reply: r.reply })) }];
}

/** features/seo/ReadyCars.tsx: the cars ready to book and "Request this exact car". */
export function readyCars(title: string, want: string): PageBlock[] {
  return [{ t: 'cars', title, lead: 'Ready to book now, delivered or picked up in Toronto:', limit: 6 },
    { t: 'b-box', title: 'Request this exact car', body: `Tell us your dates and we look for ${want} for you. Nothing is booked or charged.`, link: { label: 'Request it', to: requestHref(want) } }];
}

/** components/AnswerBlock.tsx: the short answer and its rows. */
export function answer(lead: string, rows: Array<[string, string]>, title = 'The short answer'): PageBlock[] {
  return [{ t: 'h', text: title, level: 3 }, { t: 'p', text: lead, tone: 'lead' }, ...(rows.length ? [{ t: 'facts', rows } as PageBlock] : [])];
}

/** features/seo/Depth.tsx DepthSections: the board (At a glance, one card per section, the sources). */
export function depth(d: DepthText, withFaq = false): PageBlock[] {
  if (!d.sections.length) return [];
  const seen = new Set<string>();
  const glance: Array<{ value: string; unit?: string; label: string }> = [];
  for (const s of d.sections) for (const x of s.stats ?? []) {
    const k = `${x.label}|${x.value}`;
    if (x.key && !seen.has(k) && glance.length < 8) { seen.add(k); glance.push({ value: x.value, ...(x.unit ? { unit: x.unit } : {}), label: x.label }); }
  }
  const gauge = d.sections.find((s) => s.gauge)?.gauge ?? null;
  const sections: BDepthSection[] = d.sections.map((s) => ({ heading: s.heading, paras: s.paras, ...(s.stats?.length ? { stats: s.stats.map((x) => ({ value: x.value, ...(x.unit ? { unit: x.unit } : {}), label: x.label })) } : {}),
    ...(s.gauge ? { gauge: s.gauge } : {}), ...(s.chart ? { chart: s.chart } : {}), ...(s.timeline?.length ? { timeline: s.timeline } : {}), ...(s.swatches?.length ? { swatches: s.swatches } : {}),
    ...(s.table ? { table: s.table } : {}), ...(s.links?.length ? { links: s.links } : {}) }));
  return [{ t: 'b-depth', glance: glance.length >= 3 || (gauge && glance.length) ? glance : [], gauge: glance.length >= 3 || glance.length ? gauge : null, sections, attributions: d.attributions },
    ...(withFaq && d.faq.length ? [{ t: 'faq', title: 'Questions', items: d.faq } as PageBlock] : [])];
}

/** The search pages' trust band (features/seo/kit/Kit.tsx KitTrust), for renting and for a request. */
export const TRUST_RENT = ['No payment to request', 'A person confirms the car and the price', 'Delivered or picked up', 'Every fee shown before you pay'];
export const TRUST_REQUEST = ['A person reads every request', 'We reply by email or phone', 'A rental car while yours is in', 'Nothing is charged to ask'];

const txt = (h: string) => h.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const cells = (row: string) => [...row.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((m) => txt(m[1]!));
/** A guide's or a note's rendered Markdown (features/guides/markdown.ts render) as blocks: headings, paragraphs, lists,
 *  tables and pictures, in order. */
export function articleBlocks(html: string): PageBlock[] {
  const out: PageBlock[] = [];
  const re = /<h([23])[^>]*>([\s\S]*?)<\/h\1>|<p[^>]*>([\s\S]*?)<\/p>|<(ul|ol)[^>]*>([\s\S]*?)<\/\4>|<table[^>]*>([\s\S]*?)<\/table>|<img[^>]*?src="([^"]+)"[^>]*?alt="([^"]*)"/g;
  for (const m of html.matchAll(re)) {
    if (m[1]) out.push({ t: 'h', text: txt(m[2]!), level: m[1] === '3' ? 3 : 2 });
    else if (m[3] !== undefined) { const t = txt(m[3]); if (t) out.push({ t: 'p', text: t }); }
    else if (m[4]) out.push({ t: 'list', ordered: m[4] === 'ol', items: [...m[5]!.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((x) => txt(x[1]!)) });
    else if (m[6] !== undefined) {
      const head = /<thead>([\s\S]*?)<\/thead>/.exec(m[6]);
      const body = /<tbody>([\s\S]*?)<\/tbody>/.exec(m[6]);
      out.push({ t: 'table', head: head ? cells(head[1]!) : [], rows: [...(body?.[1] ?? '').matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((r) => cells(r[1]!)) });
    } else if (m[7]) out.push({ t: 'b-photo', photo: { url: m[7].startsWith('/') ? `${siteUrl()}${m[7]}` : m[7], alt: txt(m[8] ?? '') } });
  }
  return out;
}
