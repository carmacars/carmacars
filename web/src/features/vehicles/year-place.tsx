import 'server-only';
import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { JsonLd } from '@/components/JsonLd';
import { breadcrumbLd, faqLd, type Trail } from '@/features/seo/meta';
import { DepthSections } from '@/features/seo/Depth';
import { KitToc } from '@/features/seo/kit/Kit';
import { SiteReviews } from '@/features/seo/SiteReviews';
import { fill, getClasses, getTokens } from '@/lib/site';
import { dimsFor, fit, fuelWord, ratingRange, shortPlace, specs } from './content';
import { tiers as getTiers, vehicleMeta, yearPage, yearPlacePage, type YearPlacePage } from './data';
import { vehicleProps } from './deep';
import { CARS_TREE, fullDepth, type PageTree } from './full-depth';
import { InventoryBlock, productLd, Questions, SpecsTable, standIn, VehicleHead } from './parts';
import { stockPhoto } from './photo';
import { extras, ForSaleBlock, RentFirst } from './twin';
import { LeadForm } from './LeadForm';
import { chooseText, writeKit } from '@/features/kit';
import { KitText } from '@/features/kit/KitText';
import { vehicleInput, vehicleKit } from '@/features/kit/pages';
import '@/styles/vehicles.css';

// REQ-678: the matrix page, a model year in an Ontario place (/cars/<make>/<model>/<year>/<place>, and the same under /buy and
// every /t/<term>), with every section of the owner's Nov 30 list (src/features/seo/vehicle-sections.ts), in the search page
// kit's design: the jump chips, one fold per section with its icon, charts and the luggage fit tool. Trim pages are deleted:
// their addresses answer 301 with the year page (or the year in the place they named).

/** The page of /<tree>/<make>/<model>/<year>/<x>[/...]: the year in place x, or the 301 of an old trim address. */
export async function matrixPage(tree: PageTree, make: string, model: string, year: string, rest: string[]): Promise<YearPlacePage> {
  const [x, place, colour] = rest;
  const to = (path: string) => `${tree.base}${path.slice(5)}`;
  if (rest.length === 1) {
    const p = await yearPlacePage(make, model, year, x!);
    if (!p) notFound();
    if ('redirect' in p) permanentRedirect(to(p.redirect));
    return p;
  }
  // an old trim address below the year (<trim>/<place>[/<colour>], <trim>/colour/<colour>): the year in that place, else the year
  if (rest.length > 3 || (place === 'colour' && !colour)) notFound();
  const y = await yearPage(make, model, year);
  const p = place && place !== 'colour' ? await yearPlacePage(make, model, year, place) : null;
  permanentRedirect(to(p && !('redirect' in p) ? p.path : y.path));
}

const treeOn = (p: YearPlacePage, tree: PageTree) => {
  const s = p.settings as unknown as Record<string, unknown>;
  const on = (k: string) => s[k] !== false;
  if (tree.base === '/cars') return true;
  if (tree.base === '/buy') return on('buy_index');
  const k = tree.term?.kind;
  return k === 'detailing' ? on('detailing_index') : k === 'bodyshop' ? on('bodyshop_index') : k === 'sale' ? on('term_index') && on('buy_index') : on('term_index');
};
const at = (tree: PageTree, path: string) => `${tree.base}${path.slice(5)}`;
/** The place's name on the page: a county or region row (slug "toronto-region-on") that shares its name with a city is "Toronto Region", so the two never
 *  carry the same title, heading or description. */
export const placeName = (c: { slug: string; name: string }) => (/-region-[a-z]{2}$/.test(c.slug) && !/region/i.test(c.name) ? `${c.name} Region` : c.name);
function heads(p: YearPlacePage, tree: PageTree) {
  const name = `${p.year} ${p.make.name} ${p.model.name}`;
  const where = placeName(p.city), sw = shortPlace(where);
  // longest first; each kind of page keeps its own words in the shorter forms, so a /cars, /buy and /t page of one car never meet
  if (tree.base === '/buy') return { h1: `${name} for sale in ${where}`, titles: [`${name} for sale in ${where}: specs, recalls, costs | {{brand}}`, `${name} for sale in ${where} | {{brand}}`, `${name} for sale, ${sw} | {{brand}}`, `${name} for sale, ${sw}`] };
  if (tree.term) return { h1: `${tree.term.name}: ${name} in ${where}`, titles: [`${tree.term.name} for the ${name} in ${where} | {{brand}}`, `${tree.term.name}: ${name} in ${where}`, `${tree.term.name}: ${name}, ${sw}`, `${tree.term.name}, ${name}, ${sw}`] };
  return { h1: `Rent a ${name} in ${where}`, titles: [`${name} rental in ${where}: prices, specs, costs | {{brand}}`, `${name} rental in ${where} | {{brand}}`, `${name}, ${sw} | {{brand}}`, `${name}, ${sw}`] };
}

export async function matrixMeta(p: YearPlacePage, tree: PageTree = CARS_TREE): Promise<Metadata> {
  const [t, photo] = await Promise.all([getTokens(), stockPhoto(p.make.slug, p.model.slug, p.year)]);
  const sp = specs(p.variants, p.settings);
  const h = heads(p, tree);
  const ok = p.indexable && treeOn(p, tree);
  const use = ratingRange(sp);
  const where = placeName(p.city), nm = `${p.year} ${p.make.name} ${p.model.name}`, u = use ? `${use} combined, ` : '';
  // each tree words its own description, so a car's /cars, /buy and /t pages in one place never share one
  const desc = tree.base === '/buy'
    ? [`Buying a ${nm} in ${where}? ${u}fuel and running costs, recalls, what to check and what ours sell for. Rent one for a week first.`, `Buying a ${nm} in ${where}? ${u}recalls and what to check. Rent one for a week first.`]
    : tree.term
      ? [`${tree.term.name} for the ${nm} in ${where}: ${u}costs, recalls and what to expect, with a rental car while yours is in.`, `${tree.term.name} for the ${nm} in ${where}: costs, recalls and our prices.`]
      : [`The ${nm} in ${where}: ${u}fuel and running costs, tires, oil, recalls, parking, tolls, events, trims and our prices.`, `The ${nm} in ${where}: figures, costs, recalls and our prices.`];
  return vehicleMeta({ title: fit(h.titles, (x) => fill(x, t), 70), path: at(tree, p.path), indexable: ok,
    canonical: ok ? at(tree, p.path) : at(tree, p.year_path), photo, description: fit(desc, (x) => fill(x, t), 170, 70),
    image: standIn({ path: p.year_path, group: p.body_group, vclass: p.vclass, model: p.model.name }), imageAlt: `${p.year} ${p.make.name} ${p.model.name} studio image` });
}

/** MatrixView's data and words (the website's page and the app's native page, REQ-844). */
export async function matrixData({ p, tree = CARS_TREE }: { p: YearPlacePage; tree?: PageTree }) {
  const [t, labels, tiers, photo, nhtsa] = await Promise.all([getTokens(), getClasses().then((cs) => Object.fromEntries(cs.map((c) => [c.code, c.label]))), getTiers(),
    stockPhoto(p.make.slug, p.model.slug, p.year), extras(p.make.slug, p.model.slug, p.year, null).catch(() => null)]);
  const name = `${p.year} ${p.make.name} ${p.model.name}`;
  const where = placeName(p.city);
  const path = at(tree, p.path);
  const label = tree.base === '/cars' ? 'Fleet' : tree.base === '/buy' ? 'Buy' : tree.term!.name;
  const mk = `${tree.base}/${p.make.slug}`;
  const trail: Trail = [['Home', '/'], [label, tree.base], [p.make.name, mk], [p.model.name, `${mk}/${p.model.slug}`], [String(p.year), at(tree, p.year_path)], [where]];
  const img = standIn({ path: p.year_path, group: p.body_group, vclass: p.vclass, model: p.model.name });
  const sp = specs(p.variants, p.settings);
  const depth = await fullDepth({ p, tree, city: p.city, tiers, photo, safety: nhtsa ? { year: p.year, recalls: nhtsa.recalls, complaints: nhtsa.complaints } : null });
  const h = heads(p, tree);
  const use = ratingRange(sp);
  const lead = `The ${name} in ${where}: ${use ? `${use} combined, ` : ''}what it costs to run, what goes wrong, where to park and charge or fill up, what is on nearby, and our prices${p.city.km !== null ? `, ${p.city.km} km from us` : ''}.`;
  const F = (s: string) => fill(s, t);
  // mechanical work we arrange with a trusted shop (lead auto_service) carries no questions; every other page keeps its own
  const kind = kindOf(tree, tiers);
  const faq = kind.auto ? [] : depth.faq.map((q) => ({ question: F(q.question), answer: F(q.answer) }));
  // the writing kit's text for a search term's page (what the term is about), seeded by the page's own address
  const term = tree.term ? tiers.terms.find((x) => x.slug === tree.term!.slug) ?? null : null;
  const text = term || tree.base === '/buy' ? chooseText(p.written, writeKit(vehicleKit(vehicleInput(p as never, { sp, dims: dimsFor(p.dims, p.model.name), path, mode: tree.base === '/buy' ? 'sale' : kind.mode,
    term: term ? { slug: term.slug, name: term.name, phrase: term.phrase ?? null, kind: term.kind, lead: term.lead ?? null } : null,
    x: { recalls: nhtsa?.recalls ? nhtsa.recalls.length : null, complaints: nhtsa?.complaints ?? null, forSale: nhtsa?.for_sale.length ?? 0 } }), t))) : null;
  return { t, labels, tiers, photo, nhtsa, name, where, path, label, mk, trail, img, sp, depth, h, use, lead, F, kind, faq, term, text };
}
export async function MatrixView({ p, tree = CARS_TREE }: { p: YearPlacePage; tree?: PageTree }) {
  const { labels, tiers, photo, nhtsa, name, where, path, trail, img, sp, depth, h, use, lead, F, faq, text } = await matrixData({ p, tree });
  return (
    <div className="p-vehicle" data-page="vehicle-year-place" data-tree={tree.base}>
      <JsonLd graph={[breadcrumbLd(trail, path), productLd({ name, make: p.make.name, model: p.model.name, year: p.year, path, image: img, description: lead, inv: p.inventory,
        fuel: sp[0] ? fuelWord(sp[0].fuel) : undefined, body: p.vclass, extra: vehicleProps(sp, dimsFor(p.dims, p.model.name)), photo, offers: tree.base === '/cars' }), ...(faq.length ? [faqLd(faq)] : [])]} />
      <VehicleHead trail={trail} h1={F(h.h1)} lead={lead} img={img} alt={`${name} in the studio, a representative image`} photo={photo} also={tree.term?.also ?? (tree.base === '/cars' ? p.also : null)}
        facts={[['Combined', use ? use.split(', or')[0]! : ''], ['From us', p.city.km !== null ? `${p.city.km} km` : ''], ['Our cars', String(p.inventory.exact.length)]].filter(([, v]) => v) as Array<[string, string]>} />
      <KitToc items={depth.sections.map((s) => [s.heading.replace(new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:? ?`), '').replace(/^./, (c) => c.toUpperCase()) || s.heading, `h-depth-${s.id}`])} />
      <div className="wrap vp-body">
        <DepthSections d={depth} look="vehicle" />
        <section className="vp-sec" aria-labelledby="h-specs">
          <h2 className="d3" id="h-specs">{name} specs</h2>
          <SpecsTable sp={sp} seats={p.inventory.exact.find((c) => c.seats)?.seats ?? null} caption={`${name} powertrains`} />
        </section>
        <ServiceBlocks p={p} tree={tree} tiers={tiers} name={name} forSale={nhtsa?.for_sale ?? []} />
        {text && <KitText sections={text.sections} source={text.source} look="vehicle" />}
        <SiteReviews look="vehicle" />
        <FindForm p={p} tree={tree} tiers={tiers} name={name} where={where} />
      </div>
      <InventoryBlock inv={p.inventory} labels={labels} name={name} exactLabel={`Our ${name} cars`} sameLabel={`${p.make.name} ${p.model.name} in other years`} />
      {faq.length > 0 && <div className="wrap vp-body"><Questions items={faq} title={`The ${name} in ${where}`} /></div>}
    </div>
  );
}

// What the /buy and /t/<term> pages add to the sections (the twins' blocks before REQ-678): a rental while the car is in the shop
// or being detailed, the cars for sale by us, the financing disclaimer ("not a lender"), and the lead form.
function kindOf(tree: PageTree, tiers: Awaited<ReturnType<typeof getTiers>>) {
  const term = tree.term ? tiers.terms.find((x) => x.slug === tree.term!.slug) : null;
  const mode = tree.base === '/buy' ? 'sale' : (term?.kind ?? 'rental');
  const finance = mode === 'sale' && !!term && (term.lead === 'finance' || /financ|leas|loan/.test(term.slug));
  const auto = mode === 'bodyshop' && term?.lead === 'auto_service';
  return { mode, finance, auto, svc: mode === 'detailing' || mode === 'bodyshop' };
}

function ServiceBlocks({ p, tree, tiers, name, forSale }: { p: YearPlacePage; tree: PageTree; tiers: Awaited<ReturnType<typeof getTiers>>; name: string;
  forSale: Awaited<ReturnType<typeof extras>>['for_sale'] }) {
  const { mode, finance, auto, svc } = kindOf(tree, tiers);
  if (mode === 'rental') return null;
  const tail = p.path.slice(5);
  const shop = tiers.terms.find((x) => x.kind === 'rental' && x.slug === 'rental-car-while-car-is-in-the-shop');
  const ir = tiers.terms.find((x) => x.kind === 'rental' && /^insurance-replacement/.test(x.slug));
  const rentShop = shop ? `/t/${shop.slug}${tail}` : p.path;
  const rentReplacement = ir ? `/t/${ir.slug}${tail}` : p.path;
  const disclaimer = String((p.settings as unknown as Record<string, unknown>).finance_disclaimer ?? '');
  return (
    <>
      {auto && <RentFirst rentPath={rentShop} name={name} testId="svc-rent-first" linkText="See cars to rent" title="A rental while yours is in the shop"
        text="A trusted shop does the work and you keep driving while it has your car. We deliver a rental to you, by the day, at our usual rates." request={`a rental while my ${name} is in the shop`} />}
      {svc && !auto && <RentFirst rentPath={mode === 'bodyshop' ? rentReplacement : p.path} name={name} testId="svc-rent-first" linkText="See cars to rent"
        title={mode === 'bodyshop' ? 'An insurance replacement rental while it is repaired' : 'Rent a car while yours is detailed'}
        text={mode === 'bodyshop' ? 'Your car is in the shop; you keep driving. We deliver a rental to you, by the day, and bill your insurer when the claim covers it.' : 'Keep driving while your car is in: we deliver a rental to you and collect it when yours is ready.'}
        request={mode === 'bodyshop' ? `insurance replacement rental while my ${name} is repaired` : `a rental while my ${name} is detailed`} />}
      {mode === 'sale' && <ForSaleBlock items={forSale} name={name} />}
      {finance && <p className="alert" data-testid="finance-disclaimer"><span>{disclaimer}</span></p>}
      {mode === 'sale' && <RentFirst rentPath={p.path} name={name} testId="buy-rent-first" title="Rent it for a week before you buy"
        text={`A week of your own driving tells you more than a test drive: the commute, the parking, the fuel. Rent a ${name} from us first.`} request={`${name} for a week, before buying`} />}
    </>
  );
}

function FindForm({ p, tree, tiers, name, where }: { p: YearPlacePage; tree: PageTree; tiers: Awaited<ReturnType<typeof getTiers>>; name: string; where: string }) {
  const { mode, finance, auto } = kindOf(tree, tiers);
  if (mode === 'rental') return null;
  const disclaimer = String((p.settings as unknown as Record<string, unknown>).finance_disclaimer ?? '');
  const kind = mode === 'sale' ? (finance ? 'finance' : 'buyer') : mode === 'detailing' ? 'detailing' : auto ? 'auto_service' : 'bodyshop';
  return (
    <section className="vp-sec" aria-labelledby="h-find" id="find">
      <h2 className="d3" id="h-find">{mode === 'sale' ? (finance ? `Ask us about the ${name}` : 'Find me this car') : `Request ${tree.term!.name.toLowerCase()}`}</h2>
      <p className="small muted measure">{mode === 'sale' ? `Tell us your budget and when you want to buy; we look for a ${name} for you and reply within one business day.` : auto ? 'Tell us when suits you. A person replies within one business day and arranges it with a trusted shop or recommends one; the shop sets its own price and time.' : 'Tell us when suits you; we reply within one business day with a time and a price.'}</p>
      <LeadForm kind={kind} vehicle={name} service={tree.term?.name} place={where} disclaimer={finance ? disclaimer : undefined} />
    </section>
  );
}
