import { withArticle } from '@/lib/article';
import Link from '@/components/Link';
import type { Metadata } from 'next';
import { JsonLd } from '@/components/JsonLd';
import { breadcrumbLd, faqLd, type Trail } from '@/features/seo/meta';
import { money } from '@/lib/format';
import { fill, getClasses, getTokens, siteUrl } from '@/lib/site';
import { descriptionOptions, dimsFor, fit, fuelWord, list, ptName, rentalFaq, specs, titleOptions, ratingRange, ratingText, yearChanges, priceBasis, dollars } from './content';
import { deliveryTowns, type MakePage, type ModelPage, type YearPage, tiers as getTiers, yearPage, vehicleMeta, generationOf, generations, type Generation } from './data';
import { CostBlock, INVENTORY, InventoryBlock, productLd, Questions, SimilarModels, SpecsTable, standIn, VehicleHead, YearsTable, fromPrice } from './parts';
import { chooseText, writeKit } from '@/features/kit';
import { KitText } from '@/features/kit/KitText';
import { vehicleInput, vehicleKit, type VehicleRead } from '@/features/kit/pages';
import { classOf } from './normalise';
import type { Spec } from './content';
import { stockPhoto } from './photo';
import { extras } from './twin';
import { CARS_TREE, fullDepth } from './full-depth';
import { vehicleDepth } from '@/features/seo/depth-data';
import { SiteReviews } from '@/features/seo/SiteReviews';
import { DepthSections } from '@/features/seo/Depth';
import { modelsChart, SectionChart } from './figures';
import '@/styles/vehicles.css';

// The four vehicle pages (migration 0097; docs/changes/2026-10-21-vehicle-pages.md). Every sentence comes from the
// page's own data: the EPA powertrains, the Canadian trims, the other years and trims, our cars and the settings.

const labelsOf = async () => Object.fromEntries((await getClasses()).map((c) => [c.code, c.label]));
const lower = (s: string | null) => (classOf(s) ?? '').toLowerCase();
/** REQ-848: "2019-2021" for a generation of several model years, else the year. */
const yearLabel = (g: Generation | null, year: number) => (g && g.first !== g.last ? `${g.first}-${g.last}` : String(year));
/** The writing kit's text for a vehicle page (docs/changes/2026-10-24-writing-kit.md): written text first, else the kit's. */
function Kit({ p, sp, dims, t }: { p: VehicleRead & { written?: Parameters<typeof chooseText>[0] }; sp: Spec[]; dims?: ReturnType<typeof dimsFor>; t: Record<string, string> }) {
  const x = chooseText(p.written, writeKit(vehicleKit(vehicleInput(p, { sp, dims }), t)));
  return <KitText sections={x.sections} source={x.source} look="vehicle" />;
}
export const EPA_NOTE = 'Fuel use is the US EPA rating (fueleconomy.gov) converted to litres per 100 km; Canadian ratings can differ slightly. Trim names are the Canadian lineup.';

// ---------------------------------------------------------------- make
export async function makeMeta(p: MakePage): Promise<Metadata> {
  const [t, photo] = await Promise.all([getTokens(), stockPhoto(p.make.slug)]);
  const years = p.models.flatMap((m) => [m.first_year, m.last_year]);
  return vehicleMeta({ title: fit(titleOptions({ make: p.make.name, cars: p.inventory.real_exact, from: fromPrice(p.inventory) }), (x) => fill(x, t), 70), path: p.path, indexable: p.indexable, canonical: p.canonical, photo,
    description: fit(descriptionOptions({ make: p.make.name, count: p.models.length, firstYear: years.length ? Math.min(...years) : undefined, lastYear: years.length ? Math.max(...years) : undefined, cars: p.inventory.real_exact, from: fromPrice(p.inventory) }), (x) => fill(x, t), 170, 70),
    image: standIn({ path: p.path, group: 'car', vclass: null, model: p.make.name }), imageAlt: `${p.make.name} studio image` });
}

/** What the make page says, for the site and for the app (server/mobile/content-seo-a-vehicles.ts). */
export async function makeData({ p }: { p: MakePage }) {
  const [t, towns] = await Promise.all([getTokens(), deliveryTowns()]);
  const name = p.make.name;
  const trail: Trail = [['Home', '/'], ['Fleet', '/cars'], [name]];
  const years = p.models.flatMap((m) => [m.first_year, m.last_year]);
  const evs = p.models.filter((m) => m.fuels.includes('electric')), hy = p.models.filter((m) => m.fuels.some((f) => f === 'hybrid' || f === 'plug_in_hybrid'));
  const best = [...p.models].filter((m) => m.l100_min !== null && !m.fuels.includes('electric')).sort((a, b) => Number(a.l100_min) - Number(b.l100_min))[0];
  const current = p.models.filter((m) => m.last_year >= new Date().getFullYear() - 1);
  // REQ-1045 (Dec 25): what a renter came for first (our cars and the price), the catalogue after it
  const ours = p.inventory.exact.length, from = fromPrice(p.inventory);
  const rentLead = ours && from ? `${ours === 1 ? `One ${name}` : `${ours} ${name} cars`} to rent now, from ${from} a day. Pick your dates on a car's page; sending a request costs nothing.` : ours ? `Our ${name} cars to rent in ${t.city}.` : INVENTORY.noneP(name);
  const lineup = p.models.length
    ? `${p.models.length} ${name} models from ${Math.min(...years)} to ${Math.max(...years)}, ${current.length} of them current. ${evs.length ? `${evs.length} electric, ` : ''}${hy.length ? `${hy.length} with a hybrid, ` : ''}${best ? `the most efficient gas model is the ${best.name} at ${Number(best.l100_min).toFixed(1)} L/100 km.` : ''}`.replace(/, $/, '.')
    : '';
  const F = (x: string) => fill(x, t);
  const faq = rentalFaq({ name, cars: ours, similar: p.inventory.similar.length, ev: false }).map((q) => ({ question: F(q.question), answer: F(q.answer) }));
  const facts = ([['Our cars', ours ? String(ours) : ''], ['From', from ? `${from} a day` : ''], ['Models', p.models.length ? String(p.models.length) : '']] as Array<[string, string]>).filter(([, v]) => v);
  const models = p.models.map((m) => ({ slug: m.slug, path: m.path, name: `${name} ${m.name}`, made: `${m.first_year === m.last_year ? m.first_year : `${m.first_year} to ${m.last_year}`}${m.vclass ? `, ${lower(m.vclass)}` : ''}`,
    uses: `${m.kwh100_min !== null ? `Electric, from ${Number(m.kwh100_min).toFixed(1)} kWh/100 km` : m.l100_min !== null ? `From ${Number(m.l100_min).toFixed(1)} L/100 km` : 'Figures by trim'}${m.trims ? `, ${m.trims} Canadian trims` : ''}` }));
  // what a renter outside Toronto asks: does it come to my town, how far, for how much
  const delivery = (p.inventory.real_exact > 0 ? towns : []).map((x) => ({ name: x.name, path: x.path, km: `${Math.round(Number(x.km))} km`, fee: x.fee_cents ? `from ${money(Number(x.fee_cents))}` : 'In your offer' }));
  return { t, name, trail, delivery, lead: rentLead, lineup, faq, facts, models, h1: `Rent ${withArticle(name)} in ${t.city}` };
}
export async function MakeView({ p }: { p: MakePage }) {
  const [{ t, name, trail, lead, lineup, faq, facts, models, h1, delivery }, labels, photo] = await Promise.all([makeData({ p }), labelsOf(), stockPhoto(p.make.slug)]);
  const img = standIn({ path: p.path, group: 'car', vclass: null, model: name });
  return (
    <div className="p-vehicle" data-page="vehicle-make">
      <JsonLd graph={[breadcrumbLd(trail, p.path), faqLd(faq),
        { '@type': 'ItemList', name: `${name} models`, itemListElement: models.slice(0, 100).map((m, i) => ({ '@type': 'ListItem', position: i + 1, url: siteUrl() + m.path, name: m.name })) }]} />
      <VehicleHead trail={trail} h1={h1} lead={lead} img={img} alt={`${name} in the studio, a representative image`} photo={photo}
        facts={facts} />
      <InventoryBlock inv={p.inventory} labels={labels} name={name} exactLabel={`Our ${name} cars`} sameLabel="" first={9} lead={false} />
      <div className="wrap vp-body">
        {delivery.length > 0 && <section className="vp-sec" aria-labelledby="h-delivery" data-testid="vp-delivery">
          <h2 className="d3" id="h-delivery">{name} rental delivered to your town</h2>
          <p>We bring the car to your door and collect it after. The fee is for each way; your offer has the exact amount for your address.</p>
          <div className="table-scroll" tabIndex={0} role="region" aria-label={`${name} delivery by town`}><table className="data"><thead><tr><th scope="col">Town</th><th scope="col">From us</th><th scope="col">Delivery, each way</th></tr></thead>
            <tbody>{delivery.map((x) => <tr key={x.path}><th scope="row"><Link prefetch={false} className="link" href={x.path}>{x.name}</Link></th><td>{x.km}</td><td>{x.fee}</td></tr>)}</tbody></table></div>
        </section>}
        <section className="vp-sec" aria-labelledby="h-models">
          <h2 className="d3" id="h-models">{name} models</h2>
          {lineup && <p>{lineup}</p>}
          <SectionChart c={modelsChart(p.models)} />
          {models.length ? <ul className="hub-grid" data-testid="vp-models">{models.map((m) => (
            <li key={m.slug}><Link prefetch={false} className="hub-card" href={m.path}><h3>{m.name}</h3>
              <p>{m.made}</p>
              <p>{m.uses}</p></Link></li>))}</ul>
            : <p className="small muted">Our {name} cars and similar cars are below.</p>}
          <p className="xs muted">{EPA_NOTE}</p>
        </section>
        <Kit p={p} sp={[]} t={t} />
      </div>
      <div className="wrap vp-body"><p className="small" data-testid="vp-buy-link"><Link prefetch={false} className="link" href={`/buy${p.path.slice(5)}`}>Buying {withArticle(name)}? Specs, recalls and what to check</Link></p></div>
      <div className="wrap vp-body"><Questions items={faq} title={`Renting ${withArticle(name)} in ${t.city}`} /></div>
    </div>
  );
}

// ---------------------------------------------------------------- model
export async function modelMeta(p: ModelPage): Promise<Metadata> {
  const [t, photo] = await Promise.all([getTokens(), stockPhoto(p.make.slug, p.model.slug)]);
  const ys = p.years.map((y) => y.year);
  const l = p.years.map((y) => y.l100_min).filter((x): x is number => x !== null).map(Number);
  return vehicleMeta({ title: fit(titleOptions({ make: p.make.name, model: p.model.name }), (x) => fill(x, t), 70), path: p.path, indexable: p.indexable, canonical: p.canonical, photo,
    description: fit(descriptionOptions({ make: p.make.name, model: p.model.name, firstYear: ys.length ? Math.min(...ys) : undefined, lastYear: ys.length ? Math.max(...ys) : undefined,
      use: l.length ? `from ${Math.min(...l).toFixed(1)} L/100 km` : undefined, cars: p.inventory.exact.length }), (x) => fill(x, t), 170, 70),
    image: standIn({ path: p.path, group: p.body_group, vclass: p.model.vclass, model: p.model.name }), imageAlt: `${p.make.name} ${p.model.name} studio image` });
}

/** ModelView's data and words (the website's page and the app's native page, REQ-844). */
export async function modelData({ p }: { p: ModelPage }) {
  const [t, labels, photo] = await Promise.all([getTokens(), labelsOf(), stockPhoto(p.make.slug, p.model.slug)]);
  const name = `${p.make.name} ${p.model.name}`;
  const trail: Trail = [['Home', '/'], ['Fleet', '/cars'], [p.make.name, `/cars/${p.make.slug}`], [p.model.name]];
  const img = standIn({ path: p.path, group: p.body_group, vclass: p.model.vclass, model: p.model.name });
  const ys = p.years.map((y) => y.year);
  const rated = p.years.filter((y) => y.l100_min !== null || y.kwh100_min !== null);
  const bestYear = [...rated].sort((a, b) => Number(a.l100_min ?? a.kwh100_min) - Number(b.l100_min ?? b.kwh100_min))[0];
  const trimNames = [...new Set(p.years.flatMap((y) => y.trims.map((x) => x.name)))];
  const lead = ys.length
    ? `The ${name}${p.model.vclass ? `, a ${lower(p.model.vclass).replace(/s$/, '')},` : ''} ${ys.length === 1 ? `of the ${ys[0]} model year` : `in ${ys.length} model years from ${Math.min(...ys)} to ${Math.max(...ys)}`}.${bestYear ? ` The most efficient is the ${bestYear.year} at ${bestYear.kwh100_min !== null ? `${Number(bestYear.kwh100_min).toFixed(1)} kWh/100 km` : `${Number(bestYear.l100_min).toFixed(1)} L/100 km`} combined.` : ''}${trimNames.length ? ` Canadian trims include ${list(trimNames.slice(0, 5))}.` : ''}`
    : `Our ${name} cars to rent in ${t.city}.`;
  const price = fromPrice(p.inventory);
  const latest = rated[0];
  const cost = latest ? (latest.kwh100_min !== null ? Math.round(Number(latest.kwh100_min) * p.settings.elec_cents) : Math.round(Number(latest.l100_min) * p.settings.gas_cents)) : null;
  const faq = rentalFaq({ name, cars: p.inventory.exact.length, similar: p.inventory.similar.length, ev: !!latest && latest.kwh100_min !== null,
    cost100: cost !== null ? dollars(cost) : null, cheapestUse: latest ? (latest.kwh100_min !== null ? `${Number(latest.kwh100_min).toFixed(1)} kWh/100 km for the ${latest.year}` : `${Number(latest.l100_min).toFixed(1)} L/100 km for the ${latest.year}`) : undefined,
    basis: latest ? priceBasis({ fuel: latest.kwh100_min !== null ? 'electric' : 'gasoline' }, p.settings) : undefined });
  const depth = await vehicleDepth({ path: p.path, name: ys.length ? `${Math.max(...ys)} ${name}` : name, make: p.make.name, model: p.model.name, year: ys.length ? Math.max(...ys) : null,
    segment: p.model.vclass, inv: p.inventory, related: p.years.slice(0, 10).map((y) => ({ href: y.path, label: `${y.year} ${name}` })) });
  // Dec 6 (the owner: pages were thin): the model page carries the same sourced sections as its newest model year's page
  // (performance, ratings, range, luggage, production, parking, recalls); a failed read keeps the short depth above
  const newest = ys.length ? await Promise.all([yearPage(p.make.slug, p.model.slug, String(Math.max(...ys))), extras(p.make.slug, p.model.slug, Math.max(...ys), null).catch(() => null), getTiers()])
    .then(([yp, nh, tiers]) => fullDepth({ p: yp, tree: CARS_TREE, tiers, photo, safety: nh ? { year: yp.year, recalls: nh.recalls, complaints: nh.complaints } : null })).catch(() => null) : null;
  const shown = newest ?? depth;
  faq.push(...shown.faq);
  const F = (x: string) => fill(x, t);
  return { t, labels, photo, name, trail, img, ys, rated, bestYear, trimNames, lead, price, latest, cost, faq, depth, newest, shown, F };
}
export async function ModelView({ p }: { p: ModelPage }) {
  const { t, labels, photo, name, trail, img, ys, lead, price, faq, shown, F } = await modelData({ p });
  return (
    <div className="p-vehicle" data-page="vehicle-model">
      <JsonLd graph={[breadcrumbLd(trail, p.path), productLd({ name, make: p.make.name, model: p.model.name, path: p.path, image: img, description: lead, inv: p.inventory, photo }),
        faqLd(faq.map((q) => ({ question: F(q.question), answer: F(q.answer) })))]} />
      <VehicleHead trail={trail} h1={`Rent ${withArticle(name)} in ${t.city}`} lead={lead} img={img} alt={`${name} in the studio, a representative image`} photo={photo}
        facts={[[ys.length === 1 ? 'Model year' : 'Years', ys.length === 1 ? String(ys[0]) : ys.length ? `${Math.min(...ys)} to ${Math.max(...ys)}` : ''], ['Our cars', p.inventory.exact.length ? String(p.inventory.exact.length) : ''], ...(price ? [['From', `${price} a day`]] : [])].filter(([, v]) => v) as Array<[string, string]>} />
      <div className="wrap vp-body">
        {p.years.length > 0 && <section className="vp-sec" aria-labelledby="h-years">
          <h2 className="d3" id="h-years">Every {name} year</h2>
          <YearsTable years={p.years} runs={await generations(p.make.slug, p.model.slug)} caption={`${name} model years`} />
          <p className="xs muted">{EPA_NOTE}</p>
        </section>}
        <DepthSections d={shown} look="vehicle" />
        <Kit p={p} sp={[]} t={t} />
        <SiteReviews look="vehicle" />
        <SimilarModels items={p.similar_models} title={`Similar to the ${name}`} />
      </div>
      <div className="wrap vp-body"><p className="small" data-testid="vp-buy-link"><Link prefetch={false} className="link" href={`/buy${p.path.slice(5)}`}>Buying {withArticle(name)}? Specs, recalls and what to check</Link></p></div>
      <InventoryBlock inv={p.inventory} labels={labels} name={name} exactLabel={`Our ${name} cars`} sameLabel="" />
      <div className="wrap vp-body"><Questions items={faq.map((q) => ({ question: F(q.question), answer: F(q.answer) }))} title={`Renting ${withArticle(name)}`} /></div>
    </div>
  );
}

// ---------------------------------------------------------------- year
export async function yearMeta(p: YearPage): Promise<Metadata> {
  const [t, photo, g] = await Promise.all([getTokens(), stockPhoto(p.make.slug, p.model.slug, p.year), generationOf(p.make.slug, p.model.slug, p.year)]);
  const sp = specs(p.variants, p.settings);
  const label = yearLabel(g, p.year);
  return vehicleMeta({ title: fit(titleOptions({ make: p.make.name, model: p.model.name, year: label }), (x) => fill(x, t), 70), path: p.path, indexable: p.indexable, canonical: p.canonical, photo,
    description: fit(descriptionOptions({ make: p.make.name, model: p.model.name, year: label, use: ratingRange(sp), trims: p.trims.map((x) => x.name), cars: p.inventory.exact.length }), (x) => fill(x, t), 170, 70),
    image: standIn({ path: p.path, group: p.body_group, vclass: p.vclass, model: p.model.name }), imageAlt: `${label} ${p.make.name} ${p.model.name} studio image` });
}

/** YearView's data and words (the website's page and the app's native page, REQ-844). */
export async function yearData({ p }: { p: YearPage }) {
  const [t, labels, photo, runs] = await Promise.all([getTokens(), labelsOf(), stockPhoto(p.make.slug, p.model.slug, p.year), generations(p.make.slug, p.model.slug)]);
  // REQ-848: the page of a generation (the run's newest year) names every year of the run
  const g = runs.find((r) => r.years.includes(p.year)) ?? null;
  const label = yearLabel(g, p.year);
  const inRun = g && g.years.length > 1 ? g.years : null;
  const name = `${label} ${p.make.name} ${p.model.name}`;
  const modelPath = `/cars/${p.make.slug}/${p.model.slug}`;
  const trail: Trail = [['Home', '/'], ['Fleet', '/cars'], [p.make.name, `/cars/${p.make.slug}`], [p.model.name, modelPath], [label]];
  const img = standIn({ path: p.path, group: p.body_group, vclass: p.vclass, model: p.model.name });
  const sp = specs(p.variants, p.settings);
  const prevSp = p.prev ? specs(p.prev.variants, p.settings) : [];
  const changes = yearChanges({ year: p.year, cur: sp, prevYear: inRun && p.prev && inRun.includes(p.prev.year) ? null : p.prev?.year ?? null, prev: prevSp, curTrims: p.trims.map((x) => x.name), prevTrims: p.prev?.trims ?? [] });
  const cheapest = sp.filter((x) => x.cost100 !== null)[0];
  const lead = `${sp.length ? `The ${name} came with ${sp.length === 1 ? `one powertrain, the ${ptName(sp[0]!)}` : `${sp.length} powertrains`}, rated ${ratingRange(sp)} combined.` : `The ${name}.`}${p.trims.length ? ` In Canada it was sold as the ${list(p.trims.map((x) => x.name))}.` : ''}${p.vclass ? ` EPA class: ${lower(p.vclass)}.` : ''}`;
  const seats = p.inventory.exact.find((c) => c.seats)?.seats ?? null;
  // release 35 (M): the depth sections (sourced specs, maintenance, cars and prices, requirements, related links)
  // the NHTSA recalls and complaints of this model year feed the common issues section; a failed read leaves it out
  // REQ-678: every section of the owner's list (src/features/seo/vehicle-sections.ts); the place sections are on the year's
  // place pages, linked below
  const [nhtsa, tiers] = await Promise.all([extras(p.make.slug, p.model.slug, p.year, null).catch(() => null), getTiers()]);
  const depth = await fullDepth({ p, tree: CARS_TREE, tiers, photo, safety: nhtsa ? { year: p.year, recalls: nhtsa.recalls, complaints: nhtsa.complaints } : null });
  const places = tiers.places.filter((x) => x.kind !== 'country' && x.kind !== 'province');
  const faq = [...rentalFaq({ name, cars: p.inventory.exact.length, similar: p.inventory.similar.length, ev: cheapest?.fuel === 'electric',
    cost100: cheapest ? dollars(cheapest.cost100) : null, cheapestUse: cheapest ? `${ratingText(cheapest)} (${ptName(cheapest)})` : undefined, basis: cheapest ? priceBasis(cheapest, p.settings) : undefined }), ...depth.faq];
  const F = (x: string) => fill(x, t);
  return { t, labels, photo, runs, label, inRun, name, modelPath, trail, img, sp, prevSp, changes, cheapest, lead, seats, nhtsa, tiers, depth, places, faq, F };
}
export async function YearView({ p }: { p: YearPage }) {
  const { t, labels, photo, runs, label, inRun, name, trail, img, sp, changes, lead, seats, depth, places, faq, F } = await yearData({ p });
  return (
    <div className="p-vehicle" data-page="vehicle-year">
      <JsonLd graph={[breadcrumbLd(trail, p.path), productLd({ name, make: p.make.name, model: p.model.name, year: p.year, path: p.path, image: img, description: lead, inv: p.inventory,
        fuel: sp[0] ? fuelWord(sp[0].fuel) : undefined, body: p.vclass, photo }), faqLd(faq.map((q) => ({ question: F(q.question), answer: F(q.answer) })))]} />
      <VehicleHead trail={trail} h1={`Rent ${withArticle(name)} in ${t.city}`} lead={lead} img={img} alt={`${name} in the studio, a representative image`} photo={photo}
        facts={[['Powertrains', String(sp.length || '')], ['Combined', sp.length ? ratingRange(sp).split(', or')[0]! : ''], ['Trims', String(p.trims.length || '')], ['Our cars', String(p.inventory.exact.length)]].filter(([, v]) => v) as Array<[string, string]>} />
      <div className="wrap vp-body">
        {inRun && <section className="vp-sec" aria-labelledby="h-gen" data-testid="vp-generation">
          <h2 className="d3" id="h-gen">{p.make.name} {p.model.name} {inRun[0]} to {inRun[inRun.length - 1]}: one generation</h2>
          <p>The {inRun.join(', ').replace(/, (\d+)$/, ' and $1')} {p.model.name} share the same engines, drive and fuel ratings and the same Canadian trims, so this one page covers all {inRun.length} model years.</p>
          <YearsTable years={p.other_years.filter((y) => inRun.includes(y.year))} current={inRun} runs={runs} caption={`${p.make.name} ${p.model.name} ${label} model years`} />
        </section>}
        <DepthSections d={depth} look="vehicle" />
        <section className="vp-sec" aria-labelledby="h-specs">
          <h2 className="d3" id="h-specs">{name} specs</h2>
          <SpecsTable sp={sp} seats={seats} caption={`${name} powertrains`} />
        </section>
        <CostBlock sp={sp} s={p.settings} name={name} />
        <Kit p={p} sp={sp} t={t} />
        <SiteReviews look="vehicle" />
        {places.length > 0 && <section className="vp-sec" aria-labelledby="h-places" data-testid="vp-places">
          <h2 className="d3" id="h-places">The {name} in your area</h2>
          <ul className="chips">{places.map((x) => <li key={x.slug}><Link prefetch={false} className="chip" href={`${p.path}/${x.slug}`}>{x.name}</Link></li>)}</ul>
        </section>}
        {changes.length > 0 && <section className="vp-sec" aria-labelledby="h-changed" data-testid="vp-changes">
          <h2 className="d3" id="h-changed">What changed for {p.year}</h2>
          <ul className="featlist">{changes.map((c) => <li key={c}>{c}</li>)}</ul>
        </section>}
        <section className="vp-sec" aria-labelledby="h-years">
          <h2 className="d3" id="h-years">Other {p.make.name} {p.model.name} years</h2>
          <YearsTable years={p.other_years} current={inRun ?? p.year} runs={runs} caption={`${p.make.name} ${p.model.name} model years`} />
          <p className="xs muted">{EPA_NOTE}</p>
        </section>
        <p className="small"><Link prefetch={false} className="link" href={`/buy${p.path.slice(5)}`}>Buying {withArticle(name)}? Specs, recalls and what to check</Link></p>
        <SimilarModels items={p.similar_models} title={`Other ${p.year} ${lower(p.vclass) || 'cars'} like it`} />
      </div>
      <InventoryBlock inv={p.inventory} labels={labels} name={name} exactLabel={`Our ${name} cars`} sameLabel={`${p.make.name} ${p.model.name} in other years`} />
      <div className="wrap vp-body"><Questions items={faq.map((q) => ({ question: F(q.question), answer: F(q.answer) }))} title={`Renting the ${name}`} /></div>
    </div>
  );
}
