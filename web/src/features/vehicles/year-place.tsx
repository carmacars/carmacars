import 'server-only';
import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { JsonLd } from '@/components/JsonLd';
import { breadcrumbLd, faqLd, type Trail } from '@/features/seo/meta';
import { DepthSections } from '@/features/seo/Depth';
import { KitToc } from '@/features/seo/kit/Kit';
import { SiteReviews } from '@/features/seo/SiteReviews';
import { fill, getClasses, getTokens } from '@/lib/site';
import { dimsFor, fit, fuelWord, ratingRange, specs } from './content';
import { tiers as getTiers, vehicleMeta, yearPage, yearPlacePage, type YearPlacePage } from './data';
import { vehicleProps } from './deep';
import { CARS_TREE, fullDepth, type PageTree } from './full-depth';
import { InventoryBlock, productLd, Questions, SpecsTable, standIn, VehicleHead } from './parts';
import { stockPhoto } from './photo';
import { extras } from './twin';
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
function heads(p: YearPlacePage, tree: PageTree) {
  const name = `${p.year} ${p.make.name} ${p.model.name}`;
  const where = p.city.name;
  if (tree.base === '/buy') return { h1: `${name} for sale in ${where}`, title: `${name} for sale in ${where}: specs, recalls, costs | {{brand}}` };
  if (tree.term) return { h1: `${tree.term.name}: ${name} in ${where}`, title: `${tree.term.name} for the ${name} in ${where} | {{brand}}` };
  return { h1: `Rent a ${name} in ${where}`, title: `${name} rental in ${where}: prices, specs, costs | {{brand}}` };
}

export async function matrixMeta(p: YearPlacePage, tree: PageTree = CARS_TREE): Promise<Metadata> {
  const [t, photo] = await Promise.all([getTokens(), stockPhoto(p.make.slug, p.model.slug, p.year)]);
  const sp = specs(p.variants, p.settings);
  const h = heads(p, tree);
  const ok = p.indexable && treeOn(p, tree);
  const use = ratingRange(sp);
  const desc = [`The ${p.year} ${p.make.name} ${p.model.name} in ${p.city.name}: ${use ? `${use} combined, ` : ''}fuel and running costs, tires, oil, recalls, parking, tolls, events, trims and our prices.`,
    `The ${p.year} ${p.make.name} ${p.model.name} in ${p.city.name}: figures, costs, recalls and our prices.`];
  return vehicleMeta({ title: fit([h.title, `${p.year} ${p.make.name} ${p.model.name}, ${p.city.name} | {{brand}}`], (x) => fill(x, t), 70), path: at(tree, p.path), indexable: ok,
    canonical: ok ? at(tree, p.path) : at(tree, p.year_path), photo, description: fit(desc, (x) => fill(x, t), 170, 70),
    image: standIn({ path: p.year_path, group: p.body_group, vclass: p.vclass, model: p.model.name }), imageAlt: `${p.year} ${p.make.name} ${p.model.name} studio image` });
}

export async function MatrixView({ p, tree = CARS_TREE }: { p: YearPlacePage; tree?: PageTree }) {
  const [t, labels, tiers, photo, nhtsa] = await Promise.all([getTokens(), getClasses().then((cs) => Object.fromEntries(cs.map((c) => [c.code, c.label]))), getTiers(),
    stockPhoto(p.make.slug, p.model.slug, p.year), extras(p.make.slug, p.model.slug, p.year, null).catch(() => null)]);
  const name = `${p.year} ${p.make.name} ${p.model.name}`;
  const where = p.city.name;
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
  const faq = depth.faq.map((q) => ({ question: F(q.question), answer: F(q.answer) }));
  return (
    <div className="p-vehicle" data-page="vehicle-year-place" data-tree={tree.base}>
      <JsonLd graph={[breadcrumbLd(trail, path), productLd({ name, make: p.make.name, model: p.model.name, year: p.year, path, image: img, description: lead, inv: p.inventory,
        fuel: sp[0] ? fuelWord(sp[0].fuel) : undefined, body: p.vclass, extra: vehicleProps(sp, dimsFor(p.dims, p.model.name)), photo, offers: tree.base === '/cars' }), ...(faq.length ? [faqLd(faq)] : [])]} />
      <VehicleHead trail={trail} h1={F(h.h1)} lead={lead} img={img} alt={`${name} in the studio, a representative image`} photo={photo} also={tree.term?.also ?? (tree.base === '/cars' ? p.also : null)}
        facts={[['Combined', use ? use.split(', or')[0]! : ''], ['From us', p.city.km !== null ? `${p.city.km} km` : ''], ['Our cars', String(p.inventory.exact.length)]].filter(([, v]) => v) as Array<[string, string]>} />
      <KitToc items={depth.sections.map((s) => [s.heading.replace(new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:? ?`), '').replace(/^./, (c) => c.toUpperCase()) || s.heading, `h-depth-${s.id}`])} />
      <div className="wrap vp-body">
        <section className="vp-sec" aria-labelledby="h-specs">
          <h2 className="d3" id="h-specs">{name} specs</h2>
          <SpecsTable sp={sp} seats={p.inventory.exact.find((c) => c.seats)?.seats ?? null} caption={`${name} powertrains`} />
        </section>
        <DepthSections d={depth} look="vehicle" open={3} />
        <SiteReviews look="vehicle" />
      </div>
      <InventoryBlock inv={p.inventory} labels={labels} name={name} exactLabel={`Our ${name} cars`} sameLabel={`${p.make.name} ${p.model.name} in other years`} />
      <div className="wrap vp-body"><Questions items={faq} title={`The ${name} in ${where}`} /></div>
    </div>
  );
}
