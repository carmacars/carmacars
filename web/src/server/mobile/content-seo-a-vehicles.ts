import { withArticle } from '@/lib/article';
import 'server-only';
import type { PageBlock, PageDoc } from '@/features/mobile-api/contract';
import { chooseText, writeKit } from '@/features/kit';
import { vehicleInput, vehicleKit } from '@/features/kit/pages';
import type { Trail } from '@/features/seo/meta';
import { makePage, modelPage, yearPage, type MakePage, type ModelPage, type TrimPage, type YearPage } from '@/features/vehicles/data';
import { dimRows, statRows, type Spec } from '@/features/vehicles/content';
import { costTable, INVENTORY, requestHref, similarLine, specRows, SPECS_NONE, yearCells, YEARS_HEAD, type Inventory, type SimilarModel } from '@/features/vehicles/parts';
import { cityKm, cityLead, type City } from '@/features/vehicles/deep';
import { EPA_NOTE, makeData, modelData, yearData } from '@/features/vehicles/views';
import { kindOf, matrixData, matrixPage } from '@/features/vehicles/year-place';
import { BUY, complaintTop, termRedirect, termIndexData, termTree, twinData, twinPage } from '@/features/vehicles/twin';
import type { PageTree } from '@/features/vehicles/full-depth';
import { money } from '@/lib/format';
import { fill, getTokens } from '@/lib/site';
import { SEO_WORDS as W } from '@/features/site-pages/seo-copy';
import { SERVICE_WORDS as SW } from '@/features/vehicles/service-words';
type Mode = 'rental' | 'sale' | 'detailing' | 'bodyshop';
import { board, business, carCard, faqBlock, kitCards, reviews, services } from './content-seo-a-parts';
import { vehicleForm } from './seo-b/forms';

// REQ-844 slice 1, group A: the vehicle pages below a make (/cars/<make>/<model>[/<year>[/<place>]], app/cars/[slug]/[...rest])
// and their search term twins (/t/<term>/..., app/t/[...seg]) as blocks for the app, from the views' own data
// (features/vehicles/views.tsx modelData and yearData, year-place.tsx matrixData, twin.tsx twinData).

type Built = Omit<PageDoc, 'page'> | null;
const SALE: PageTree = { base: '/buy', term: null };
type Faq = Array<{ question: string; answer: string }>;
const crumb = (trail: Trail) => (trail.length > 2 ? trail[trail.length - 2]![0] : undefined);
const doc = (o: { trail: Trail; h1: string; lead: string; facts: Array<[string, string]> }, blocks: PageBlock[]): Built =>
  ({ title: o.h1, eyebrow: crumb(o.trail), h1: o.h1, lead: o.lead, dark: true, blocks: [...(o.facts.length ? [{ t: 'facts', rows: o.facts, dark: true } as PageBlock] : []), ...blocks] });
const kit = (p: Parameters<typeof vehicleInput>[0] & { written?: Parameters<typeof chooseText>[0] }, sp: Spec[], t: Record<string, string>) =>
  kitCards(chooseText(p.written, writeKit(vehicleKit(vehicleInput(p, { sp }), t))).sections);

/** The specs table: one powertrain as label and value pairs, several as a card per figure. */
function specs(title: string, sp: Spec[], seats?: number | null): PageBlock[] {
  if (!sp.length) return [{ t: 'h', text: title }, { t: 'p', text: SPECS_NONE, tone: 'muted' }];
  const rows = specRows(sp, seats);
  return [{ t: 'h', text: title }, sp.length === 1 ? { t: 'facts', rows: rows.map(([k, v]) => [k, v[0]!]) } : { t: 'table', head: ['Spec', ...sp.map((_, i) => `Powertrain ${i + 1}`)], rows: rows.map(([k, v]) => [k, ...v]) }];
}
function cost(sp: Spec[], s: Parameters<typeof costTable>[1], name: string): PageBlock[] {
  const c = costTable(sp, s, name);
  return c ? [{ t: 'h', text: c.h }, { t: 'p', text: c.p, tone: 'muted' }, { t: 'table', head: c.head, rows: c.rows }] : [];
}
const years = (title: string, ys: Parameters<typeof yearCells>[0][], at = (x: string) => x): PageBlock[] => (ys.length ? [{ t: 'h', text: title },
  { t: 'table', head: YEARS_HEAD, rows: ys.map((y) => [String(y.year), ...yearCells(y)]) },
  { t: 'links', chips: true, items: ys.map((y) => ({ label: String(y.year), to: at(y.path) })) }, { t: 'p', text: EPA_NOTE, tone: 'small' }] : []);
const similar = (title: string, items: SimilarModel[]): PageBlock[] => (items.length ? [{ t: 'links', title, items: items.map((m) => ({ label: `${m.year} ${m.make} ${m.model}`, to: m.path, note: similarLine(m) })) }] : []);

/** InventoryBlock: our exact cars, the same model in other years, similar cars, then "Request this exact car". */
function inventory(inv: Inventory, name: string, exactLabel: string, sameLabel: string): PageBlock[] {
  return [
    { t: 'seoCars', title: inv.exact.length ? exactLabel : INVENTORY.none(name), ...(inv.exact.length ? {} : { lead: INVENTORY.noneP(name) }), cars: inv.exact.map(carCard) },
    ...(inv.same_model.length ? [{ t: 'seoCars', title: sameLabel, cars: inv.same_model.map(carCard) } as PageBlock] : []),
    { t: 'seoCars', title: inv.similar.length ? INVENTORY.similar : '', cars: inv.similar.map(carCard), request: { title: W.requestH, body: W.requestP(`${withArticle(name)}`), label: W.requestBtn, to: requestHref(name) } }];
}
/** Questions: the questions, then the business facts and the other services (parts.tsx Questions). */
async function questions(items: Faq, title: string): Promise<PageBlock[]> {
  const [biz, sv] = await Promise.all([business(), services(null, title)]);
  return [...faqBlock(items, title), ...biz, ...sv];
}

export async function vehiclePage(base: 'cars' | 't' | 'buy', seg: string[]): Promise<Built> {
  // /buy (app/buy/[[...seg]]): the year in a place from 4 segments, else the for-sale twin
  if (base === 'buy') {
    if (seg.length >= 4) return matrix(await matrixPage(SALE, seg[0]!, seg[1]!, seg[2]!, seg.slice(3)), SALE);
    return twin(await twinPage(BUY, seg));
  }
  if (base === 'cars') {
    const [make, model, year, ...below] = seg;
    if (seg.length === 1) { const p = await makePage(make!); return p ? make1(p) : null; }
    if (seg.length === 2) return model1(await modelPage(make!, model!));
    if (seg.length === 3) return year1(await yearPage(make!, model!, year!));
    if (seg.length >= 4 && seg.length <= 6) return matrix(await matrixPage({ base: '/cars', term: null }, make!, model!, year!, below));
    return null;
  }
  const to = await termRedirect(seg);
  if (to) { const { permanentRedirect } = await import('next/navigation'); permanentRedirect(to); }
  const [term, ...rest] = seg;
  const tree = await termTree(term ?? '');
  if (!rest.length) return termIndex(tree);
  if (rest.length >= 4) {
    const t: PageTree = { base: tree.base, term: tree.term ? { slug: tree.term.slug, name: tree.term.name, kind: tree.term.kind, also: tree.term.also } : null };
    const [make, model, year, ...below] = rest;
    return matrix(await matrixPage(t, make!, model!, year!, below), t);
  }
  return twin(await twinPage(tree, rest));
}

async function termIndex(tree: Parameters<typeof termIndexData>[0]): Promise<Built> {
  const d = await termIndexData(tree);
  return { title: d.label, h1: d.h1, lead: d.lead, dark: true, blocks: [...(d.facts.length ? [{ t: 'facts', rows: d.facts, dark: true } as PageBlock] : []),
    ...(d.cars.length ? [{ t: 'links', title: 'Our cars', items: d.cars.map((x) => ({ label: [x.year, x.make, x.model].filter(Boolean).join(' '), to: x.path, note: `${money(x.daily_rate_cents)} a day` })) } as PageBlock] : []),
    ...(d.about ? [{ t: 'p', text: d.about } as PageBlock] : []), ...(d.disclaimer ? [{ t: 'p', text: d.disclaimer, tone: 'small' } as PageBlock] : []),
    ...(d.local || d.related.length ? [{ t: 'links', items: [...(d.local ? [{ label: d.local.label, to: d.local.href }] : []), ...d.related.map((x) => ({ label: x.label, to: x.href }))] } as PageBlock] : []),
    { t: 'links', title: 'Makes', chips: true, items: d.makes.map((m) => ({ label: m.name, to: `${tree.base}/${m.slug}` })) }, ...(d.faq.length ? await questions(d.faq, 'Questions') : []), ...await services(null, tree.base)] };
}

/** /cars/<make> (views.tsx MakeView): a car's own page is the car screen, never this one. */
async function make1(p: MakePage): Promise<Built> {
  const d = await makeData({ p });
  return doc(d, [
    ...inventory(p.inventory, d.name, `Our ${d.name} cars`, ''),
    ...(d.delivery.length ? [{ t: 'links', title: `${d.name} rental delivered to your town`, items: d.delivery.map((x) => ({ label: x.name, to: x.path, note: `${x.km} from us. Delivery each way ${x.fee.replace(/^In/, 'in')}` })) } as PageBlock] : []),
    ...(d.lineup ? [{ t: 'p', text: d.lineup } as PageBlock] : []),
    ...(d.models.length ? [{ t: 'links', title: `${d.name} models`, items: d.models.map((m) => ({ label: m.name, to: m.path, note: `${m.made}. ${m.uses}` })) } as PageBlock, { t: 'p', text: EPA_NOTE, tone: 'small' } as PageBlock] : []),
    ...kit(p, [], d.t), ...await reviews(),
    { t: 'links', items: [{ label: `Buying ${withArticle(d.name)}? Specs, recalls and what to check`, to: `/buy${p.path.slice(5)}` }] },
    ...await questions(d.faq, `Renting ${withArticle(d.name)} in ${d.t.city}`)]);
}

async function model1(p: ModelPage): Promise<Built> {
  const d = await modelData({ p });
  const ys = p.years.map((y) => y.year);
  const facts = ([['Years', ys.length ? `${Math.min(...ys)} to ${Math.max(...ys)}` : ''], ['Our cars', String(p.inventory.exact.length)], ...(d.price ? [['From', `${d.price} a day`]] : [])] as Array<[string, string]>).filter(([, v]) => v);
  const h1 = `Rent ${withArticle(d.name)} in ${d.t.city}`;
  return doc({ trail: d.trail, h1, lead: d.lead, facts }, [
    ...years(`Every ${d.name} year`, p.years),
    ...board(d.shown), ...kit(p, [], d.t), ...await reviews(), ...similar(`Similar to the ${d.name}`, p.similar_models),
    { t: 'links', items: [{ label: `Buying ${withArticle(d.name)}? Specs, recalls and what to check`, to: `/buy${p.path.slice(5)}` }] },
    ...inventory(p.inventory, d.name, `Our ${d.name} cars`, ''),
    ...await questions(d.faq.map((q) => ({ question: d.F(q.question), answer: d.F(q.answer) })), `Renting ${withArticle(d.name)}`)]);
}

async function year1(p: YearPage): Promise<Built> {
  const d = await yearData({ p });
  const facts = ([['Powertrains', String(d.sp.length || '')], ['Combined', d.sp.length ? (await import('@/features/vehicles/content')).ratingRange(d.sp).split(', or')[0]! : ''], ['Trims', String(p.trims.length || '')], ['Our cars', String(p.inventory.exact.length)]] as Array<[string, string]>).filter(([, v]) => v);
  return doc({ trail: d.trail, h1: `Rent ${withArticle(d.name)} in ${d.t.city}`, lead: d.lead, facts }, [
    ...board(d.depth), ...specs(`${d.name} specs`, d.sp, d.seats), ...cost(d.sp, p.settings, d.name), ...kit(p, d.sp, d.t), ...await reviews(),
    ...(d.places.length ? [{ t: 'h', text: `The ${d.name} in your area` } as PageBlock, { t: 'links', chips: true, items: d.places.map((x) => ({ label: x.name, to: `${p.path}/${x.slug}` })) } as PageBlock] : []),
    ...(d.changes.length ? [{ t: 'list', title: `What changed for ${p.year}`, items: d.changes } as PageBlock] : []),
    ...years(`Other ${p.make.name} ${p.model.name} years`, p.other_years),
    { t: 'links', items: [{ label: `Buying ${withArticle(d.name)}? Specs, recalls and what to check`, to: `/buy${p.path.slice(5)}` }] },
    ...similar(`Other ${p.year} ${(p.vclass ?? '').toLowerCase() || 'cars'} like it`, p.similar_models),
    ...inventory(p.inventory, d.name, `Our ${d.name} cars`, `${p.make.name} ${p.model.name} in other years`),
    ...await questions(d.faq.map((q) => ({ question: d.F(q.question), answer: d.F(q.answer) })), `Renting the ${d.name}`)]);
}

/** RentFirst: a rental while the car is in, or before buying. */
const rentFirst = (w: { title: string; text: string | ((n: string) => string); request: (n: string) => string }, name: string, rentPath: string, linkText: string): PageBlock[] => [
  { t: 'cta', title: w.title, body: typeof w.text === 'string' ? w.text : w.text(name), label: SW.requestRental, to: requestHref(w.request(name)), tone: 'dark' }, { t: 'links', items: [{ label: linkText, to: rentPath }] }];
/** What a service or buying page adds: the rental while the car is in, the cars for sale, the finance note, rent it first. */
function serviceBlocks(o: { mode: Mode; auto: boolean; svc: boolean; finance: boolean; disclaimer: string; name: string; rentShop: string; rentRepair: string; rentPath: string;
  forSale: Parameters<typeof forSale>[0]; buyFirst?: boolean }): PageBlock[] {
  if (o.mode === 'rental') return [];
  return [...(o.auto ? rentFirst(SW.shop, o.name, o.rentShop, SW.seeCars) : []),
    ...(o.svc && !o.auto ? rentFirst(o.mode === 'bodyshop' ? SW.repair : SW.detail, o.name, o.mode === 'bodyshop' ? o.rentRepair : o.rentPath, SW.seeCars) : []),
    ...(o.mode === 'sale' ? forSale(o.forSale, o.name) : []),
    ...(o.finance ? [{ t: 'alert', tone: 'warn', title: '', body: o.disclaimer } as PageBlock] : []),
    ...(o.mode === 'sale' && o.buyFirst !== false ? rentFirst(SW.buyFirst, o.name, o.rentPath, SW.rentThe(o.name)) : [])];
}
/** The lead form of a service or buying page (FindForm in year-place.tsx, the find section of twin.tsx): the web form's
 *  fields under the section's heading and line, sent to submitVehicleLead (pagesb.form 'vehicle'). */
const find = (o: { mode: Mode; auto: boolean; finance: boolean; term: string | null; name: string; place?: string; disclaimer: string }): PageBlock[] => {
  if (o.mode === 'rental') return [];
  const kind = o.mode === 'sale' ? (o.finance ? 'finance' : 'buyer') : o.mode === 'detailing' ? 'detailing' : o.auto ? 'auto_service' : 'bodyshop';
  return [{ t: 'b-form', form: vehicleForm(kind, { title: SW.findH(o.mode, o.finance, o.term, o.name), note: SW.findP(o.mode, o.auto, o.name), vehicle: o.name,
    ...(o.term ? { service: o.term } : {}), ...(o.place ? { place: o.place } : {}), ...(o.finance ? { disclaimer: o.disclaimer } : {}) }) }];
};

async function matrix(p: Awaited<ReturnType<typeof matrixPage>>, tree: PageTree = { base: '/cars', term: null }): Promise<Built> {
  const d = await matrixData({ p, tree });
  const k = kindOf(tree, d.tiers);
  const mode = k.mode as Mode;
  const facts = ([['Combined', d.use ? d.use.split(', or')[0]! : ''], ['From us', p.city.km !== null ? `${p.city.km} km` : ''], ['Our cars', String(p.inventory.exact.length)]] as Array<[string, string]>).filter(([, v]) => v);
  const tail = p.path.slice(5);
  const shop = d.tiers.terms.find((x) => x.kind === 'rental' && x.slug === 'rental-car-while-car-is-in-the-shop');
  const ir = d.tiers.terms.find((x) => x.kind === 'rental' && /^insurance-replacement/.test(x.slug));
  const name = d.name;
  const disclaimer = String((p.settings as unknown as Record<string, unknown>).finance_disclaimer ?? '');
  return doc({ trail: d.trail, h1: d.F(d.h.h1), lead: d.lead, facts }, [
    ...board(d.depth), ...specs(`${name} specs`, d.sp, p.inventory.exact.find((c) => c.seats)?.seats ?? null),
    ...serviceBlocks({ mode, auto: k.auto, svc: k.svc, finance: k.finance, disclaimer, name,
      rentShop: shop ? `/t/${shop.slug}${tail}` : p.path, rentRepair: ir ? `/t/${ir.slug}${tail}` : p.path, rentPath: p.path, forSale: d.nhtsa?.for_sale ?? [] }),
    ...(d.text ? kitCards(d.text.sections) : []), ...await reviews(), ...find({ mode, auto: k.auto, finance: k.finance, term: tree.term?.name ?? null, name, place: d.where, disclaimer }),
    ...inventory(p.inventory, name, `Our ${name} cars`, `${p.make.name} ${p.model.name} in other years`),
    ...(d.faq.length ? await questions(d.faq, `The ${name} in ${d.where}`) : [])]);
}

function forSale(items: Array<{ name: string; colour: string | null; odometer_km: number | null; asking_price_cents: number; listing: { slug: string } | null }>, name: string): PageBlock[] {
  return [{ t: 'h', text: SW.forSaleH(items.length) }, items.length
    ? { t: 'links', items: items.map((c) => ({ label: c.name, to: c.listing?.slug ? `/cars/${c.listing.slug}` : '/cars', note: `${money(c.asking_price_cents)}${c.odometer_km ? `, ${c.odometer_km.toLocaleString('en-CA')} km` : ''}${c.colour ? `, ${c.colour.toLowerCase()}` : ''}` })) }
    : { t: 'p', text: SW.forSaleNone(name) }];
}

/** TwinLinks: the other trims, places, colours and searches of the same car (chips, as on the website). */
function twinLinks(tree: PageTree, base: string, tiers: Awaited<ReturnType<typeof twinData>>['tiers'], p: TrimPage, cityS: string | null | undefined, colour: string | null | undefined, trimPath: string): PageBlock[] {
  const tail = `${cityS ? `/${cityS}` : ''}${colour ? (cityS ? `/${colour}` : `/colour/${colour}`) : ''}`;
  const rest = `${trimPath.slice(5)}${tail}`;
  const at = (path: string) => `${tree.base}${path.slice(5)}`;
  const chips = (items: Array<{ label: string; to: string }>): PageBlock[] => (items.length ? [{ t: 'links', chips: true, items }] : []);
  return [{ t: 'h', text: 'Other trims, places, colours and searches' },
    ...chips(p.siblings.filter((x) => x.slug !== p.trim.slug).map((x) => ({ label: x.name, to: `${at(x.path)}${tail}` }))),
    ...chips(tiers.places.filter((c) => c.slug !== cityS).map((c) => ({ label: c.name, to: `${base}/${c.slug}${colour ? `/${colour}` : ''}` }))),
    ...chips(tiers.colours.filter((c) => c.slug !== colour).map((c) => ({ label: c.name, to: cityS ? `${base}/${cityS}/${c.slug}` : `${base}/colour/${c.slug}` }))),
    ...chips([{ label: 'Rent', to: `/cars${rest}` }, { label: 'For sale', to: `/buy${rest}` }, ...tiers.terms.filter((x) => x.slug !== tree.term?.slug).map((x) => ({ label: x.name, to: `/t/${x.slug}${rest}` }))])];
}

function city(c: City, name: string, linkBase: string, colour?: string | null): PageBlock[] {
  const near = (n: { slug: string; name: string; km?: number | null }) => ({ label: `${n.name}${n.km ? ` (${cityKm(n.km)} km)` : ''}`, to: `${linkBase}/${n.slug}${colour ? `/${colour}` : ''}` });
  return [{ t: 'h', text: `The ${name} in ${c.name}` },
    { t: 'p', text: cityLead(c) },
    ...(c.landing ? [{ t: 'links', items: [{ label: `Car rental in ${c.name}`, to: c.landing }] } as PageBlock] : []),
    ...(c.within.length ? [{ t: 'links', title: `The ${name} in places of ${c.name}`, chips: true, items: c.within.map(near) } as PageBlock] : []),
    ...(c.nearby.length ? [{ t: 'links', title: `The ${name} near ${c.name}`, chips: true, items: c.nearby.map(near) } as PageBlock] : [])];
}

async function twin(tw: Awaited<ReturnType<typeof twinPage>>): Promise<Built> {
  const d = await twinData(tw);
  const { p, x, tree } = d;
  const t = await getTokens();
  const at = (path: string) => `${tree.base}${path.slice(5)}`;
  const isTier = 'trim_path' in p;
  const facts = ([...(d.mode === 'sale' ? [['For sale by us', String(x.for_sale.length)]] : []), ['Combined', d.sp.length ? (await import('@/features/vehicles/content')).ratingRange(d.sp).split(', or')[0]! : ''],
    ...(d.mode === 'sale' ? [['Recalls', x.recalls ? String(x.recalls.length) : '']] : [])] as Array<[string, string]>).filter(([, v]) => v);
  const name = d.name, full = d.full;
  const figs = 'variants' in p ? statRows(d.sp, p.settings) : [];
  const drows = dimRows(d.dims);
  const recalls = x.recalls ?? [];
  const complaints = x.complaints;
  return doc({ trail: d.trail, h1: d.h1, lead: d.lead, facts }, [
    ...serviceBlocks({ mode: d.mode, auto: d.auto, svc: d.svc, finance: d.finance, disclaimer: d.disclaimer, name: d.mode === 'sale' ? full : name, rentShop: d.rentShop, rentRepair: d.rentReplacement, rentPath: d.rentPath, forSale: x.for_sale, buyFirst: false }),
    ...(isTier && p.city ? city(p.city, name, at(p.trim_path), p.colour?.slug) : []),
    ...(p.level === 'make' ? [{ t: 'links', title: `${d.o.make} models`, items: (p as MakePage).models.map((m) => ({ label: `${d.o.make} ${m.name}`, to: at(m.path), note: m.first_year === m.last_year ? String(m.first_year) : `${m.first_year} to ${m.last_year}` })) } as PageBlock] : []),
    ...(p.level === 'model' ? years(`Every ${name} year`, (p as ModelPage).years, at) : []),
    ...(d.sp.length > 0 && !d.svc ? specs(`${full} specs`, d.sp) : []),
    ...(figs.length ? [{ t: 'h', text: `${full}: every figure` } as PageBlock, { t: 'table', head: ['Figure', ...d.sp.map((_, i) => (d.sp.length > 1 ? `Powertrain ${i + 1}` : full))], rows: figs.map((r) => [`${r.label}${r.note ? ` (${r.note})` : ''}`, ...r.values]) } as PageBlock] : []),
    ...(drows.length ? [{ t: 'table', head: ['Dimension', ...d.dims.map((b) => b.body)], rows: drows.map((r) => [r.label, ...r.values]) } as PageBlock] : []),
    ...(d.mode === 'rental' ? cost(d.sp, p.settings, name) : []),
    ...((d.mode === 'sale' || d.mode === 'bodyshop') && (recalls.length || complaints) ? [{ t: 'list', title: SW.checkH(name), items: [SW.recalls(recalls.length),
      ...(complaints && complaints.total > 0 ? [SW.complaints(complaints.total, complaintTop(complaints))] : []),
      ...(complaints && complaints.total === 0 ? [SW.noComplaints] : [])] } as PageBlock,
      ...(recalls.length ? [{ t: 'table', head: ['Campaign', 'Date', 'Component', 'Summary'], rows: recalls.slice(0, 20).map((k) => [k.campaign, k.date ?? '', k.component?.toLowerCase() ?? '', k.summary ?? '']) } as PageBlock] : []),
      { t: 'p', text: SW.recallSource, tone: 'small' } as PageBlock] : []),
    ...board(d.depth), ...kitCards(d.text.sections), ...await reviews(),
    ...(p.level === 'year' && (p as YearPage).trims.length ? [{ t: 'links', title: `The ${name} trims in Canada`, chips: true, items: (p as YearPage).trims.map((tr) => ({ label: tr.name, to: at(tr.path) })) } as PageBlock] : []),
    ...(p.level === 'trim' || isTier ? twinLinks(tree, at(d.trimPath), d.tiers, p as TrimPage, isTier ? (p as { city?: { slug: string } | null }).city?.slug : null,
      isTier ? (p as { colour?: { slug: string } | null }).colour?.slug : null, d.trimPath) : []),
    ...(d.mode === 'sale' ? rentFirst(SW.buyFirst, full, d.rentPath, SW.rentThe(full)) : []),
    ...find({ mode: d.mode, auto: d.auto, finance: d.finance, term: tree.term?.name ?? null, name: full, place: d.o.city ?? undefined, disclaimer: d.disclaimer }),
    ...(d.mode === 'rental' || d.svc ? inventory(d.svc ? { ...d.inv, exact: [], same_model: [] } : d.inv, d.svc ? 'car while yours is in' : full, `Our ${name} cars`, `Other ${d.o.make} ${d.o.model ?? ''} cars we have`) : []),
    ...(d.faq.length ? await questions(d.faq, d.mode === 'sale' ? `Buying the ${full}` : `${tree.term?.name ?? 'Renting'}: the ${full}`) : [])
  ].map((b) => (b.t === 'p' && typeof b.text === 'string' ? { ...b, text: fill(b.text, t) } : b)));
}
