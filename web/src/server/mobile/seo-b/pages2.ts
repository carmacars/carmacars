import 'server-only';
import type { PageBlock, PageDoc } from '@/features/mobile-api/contract';
import { getSettings } from '@/lib/site';
import { money } from '@/lib/format';
import { rpc } from '@/lib/db/repo';
import { nameOfSlugs } from '@/features/vin/car-identity';
import { answer, promo, readyCars, siteReviews, stockPhoto, TRUST_RENT } from './kit';
import { placeForm, trackerForm } from './forms';

// REQ-844 slice 1, pages B: the services hub, card coverage, gift cards, the tracker pages and renting vs owning as blocks:
// the same loaders and words as each web page (named on each function).

const cta = (h: string, p: string, label = 'Find a car', to = '/cars'): PageBlock => ({ t: 'cta', title: h, body: p, label, to, tone: 'red' });

/** app/services. */
export async function servicesPage(): Promise<PageDoc> {
  const [{ SERVICES: W }, { serviceCards }, { getAddons, getServiceFacts }, s] = await Promise.all([import('@/features/site-pages/pages-b'), import('@/features/services/catalog'), import('@/features/services/data'), getSettings()]);
  const [f, addons] = await Promise.all([getServiceFacts(), getAddons()]);
  const priced = addons.filter((a) => a.price_cents);
  const facts = (rows: Array<[string, string | null]>): PageBlock[] => { const r = rows.filter((x): x is [string, string] => !!x[1]); return r.length ? [{ t: 'facts', rows: r }] : []; };
  return { page: 'services', title: 'Services', eyebrow: W.kicker, h1: W.h1(s.brand_name), lead: W.lead(s.brand_name, s.city), dark: true, blocks: [
    { t: 'b-buttons', items: [{ label: 'Find a car', to: '/cars', primary: true }, ...(f.trackerOn ? [{ label: 'GPS tracker and kill switch', to: '/trackers' }] : [])] },
    { t: 'b-trust', items: [...W.trust] },
    ...serviceCards(f).flatMap((c): PageBlock[] => [
      { t: 'b-head', ...(c.fact ? { kicker: c.fact } : {}), title: c.title, lead: c.line },
      ...(c.key === 'addons' && priced.length ? [{ t: 'b-prices', cards: priced.slice(0, 9).map((a) => ({ forWhom: a.name, amount: money(a.price_cents!), per: W.unit[a.pricing_unit] ?? '',
        points: [...(a.description ? [a.description] : []), ...(a.cap_cents ? [`At most ${money(a.cap_cents)} for the rental`] : [])] })), fine: W.addonsFine } as PageBlock] : []),
      ...(c.key === 'trackers' ? facts([['Price', f.trackerPrice], ['When', f.trackerAvailable ? 'Installs are open' : `${f.trackerNote}. Waitlist and pre-orders are open`]]) : []),
      ...(c.key === 'delivery' ? facts([['Delivery', f.deliveryFromCents ? `From ${money(f.deliveryFromCents)}` : null], ['Airports', f.airports.map((a) => a.name).join(', ') || null]]) : []),
      ...(c.key === 'young' ? facts([['Minimum age', f.minAge ? String(f.minAge) : null], ['Licence', f.licence ? `Ontario ${f.licence}` : null]]) : []),
      { t: 'links', items: c.more.map((m) => ({ label: m.label, to: m.href })) },
      { t: 'b-buttons', items: [{ label: c.key === 'addons' ? W.addonsGo : c.go, to: c.key === 'addons' ? '/cars' : c.href }] }
    ]),
    cta(W.ctaH, W.ctaP)
  ] };
}

/** app/credit-card-rental-coverage. */
export async function coveragePage(): Promise<PageDoc> {
  const [{ CARD_COVERAGE: W }, C, { affiliateName }] = await Promise.all([import('@/features/site-pages/pages-b'), import('@/features/coverage/cards'), import('@/features/coverage/Affiliate')]);
  const list = ((await rpc('card_coverage_public', {})) as unknown as import('@/features/coverage/cards').CardList | null) ?? { cards: [], checked: null, oldest: null };
  const ca = list.cards.filter((c) => c.country === 'CA' && c.coverage !== 'none');
  const at = (n: number) => ca.filter((c) => c.max_msrp_cents === n * 100).length;
  const high = C.reaching(ca, 100000);
  const aff = await affiliateName();
  return { page: 'credit-card-rental-coverage', title: 'Credit card rental coverage', h1: W.h1, lead: W.lead, dark: true, blocks: [
    { t: 'h', text: W.firstH }, { t: 'alert', tone: 'bad', title: W.limitsTitle, body: `${W.limitsBody}${W.limitsLink}${W.limitsTail}` },
    { t: 'links', items: [{ label: W.limitsLink, to: '/car-rental/opcf-27' }] },
    { t: 'b-stats', items: [{ value: String(at(65000)), label: W.at65 }, { value: String(at(85000)), label: W.at85 }, { value: String(high.length), label: W.reach(high.map((c) => `${c.issuer} ${c.card}`).join(', ')) }] },
    { t: 'p', tone: 'small', text: W.askValue },
    { t: 'h', text: W.listH }, { t: 'alert', tone: 'warn', title: W.confirmTitle, body: W.confirmBody },
    { t: 'p', tone: 'small', text: W.checked(list.checked ? C.checkedOn(list.checked) : null) },
    { t: 'b-cards', rows: list.cards.map((c) => ({ id: c.id, country: c.country, issuer: c.issuer, card: c.card, coverage: c.coverage, max_msrp_cents: c.max_msrp_cents, value_note: c.value_note, max_days: c.max_days,
      exclusions: c.exclusions, conditions: c.conditions, car_sharing: c.car_sharing, note: c.note, guide_url: c.guide_url, source_url: c.source_url, issuer_checked: c.issuer_checked, last_checked: c.last_checked })) },
    { t: 'h', text: W.checkH }, { t: 'p', tone: 'muted', text: W.checkLead },
    { t: 'steps', items: W.checklist.map(([title, body]) => ({ title, body })) },
    ...(aff ? [{ t: 'p', tone: 'small', text: `Looking for coverage from another company? See ${aff}. ${aff} is a separate company and its product is optional. It is not issued or handled by us, and it does not replace the coverage option you choose with us. Check its terms for a rental in Ontario before you buy. We may earn a commission if you buy, at no extra cost to you.` } as PageBlock,
      { t: 'links', items: [{ label: `See ${aff}`, to: `/go/coverage?placement=card_guide` }] } as PageBlock] : []),
    { t: 'p', tone: 'small', text: `${W.p2p}${W.p2pLink}.` }, { t: 'links', items: [{ label: W.p2pLink, to: '/requirements#coverage' }] },
    { t: 'faq', title: W.faqH, items: C.cardFaq(list.cards) },
    cta(W.ctaH, W.ctaP),
    ...await promo('coverage', '/credit-card-rental-coverage')
  ] };
}

/** app/gift-cards: the facts, the buyer's balance, and the form (src/ui/pagesb/gift.tsx) while card payments are on. */
export async function giftPage(): Promise<PageDoc | null> {
  const SR = { role: 'service_role' as const };
  const [{ GIFT: W }, { currentUser }, { cardPaymentsOn }] = await Promise.all([import('@/features/site-pages/pages-b'), import('@/server/portal/data'), import('@/server/card-provider')]);
  const [facts, user, cardsOn] = await Promise.all([rpc('server_gift_cards_facts', {}, SR).then((x) => x as unknown as import('@/features/gift-cards/model').GiftFacts).catch(() => null),
    currentUser().catch(() => null), cardPaymentsOn()]);
  if (!facts?.on) return null;
  const me = user ? ((await rpc('server_my_gift_cards', { p_user: user.id }, SR).catch(() => null)) as unknown as { balance_cents: number } | null) : null;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  return { page: 'gift-cards', title: 'Gift cards', h1: W.h1, lead: W.lead(money(facts.min_cents), money(facts.max_cents)), dark: true, blocks: [
    { t: 'list', items: [...W.points] },
    ...(me && me.balance_cents > 0 ? [{ t: 'p', tone: 'small', text: W.balance(money(me.balance_cents, { cents: true })) } as PageBlock, { t: 'links', items: [{ label: W.seeThem, to: '/account/gift-cards' }] } as PageBlock] : []),
    cardsOn ? { t: 'b-gift', today, signedIn: !!user, facts: { min_cents: facts.min_cents, max_cents: facts.max_cents, presets_cents: facts.presets_cents, rental_max_days: facts.rental_max_days,
      cars: facts.cars.map((c) => ({ vehicle_id: c.vehicle_id, name: c.name })) } }
      : { t: 'alert', tone: 'warn', title: W.pausedTitle, body: W.pausedBody },
    { t: 'p', tone: 'small', text: W.fine }, { t: 'links', items: [{ label: 'Contact us', to: '/contact' }] }
  ] };
}

/** features/trackers/TrackerPage.tsx TrackerTemplate: every tracker page, in the same order. */
async function trackerDoc(x: { path: string; kicker: string; h1: string; answer: string; faq: Array<{ question: string; answer: string }>; lead?: readonly string[]; city?: string;
  own?: { h: string; p: string; steps?: Array<[string, string]>; points?: Array<{ title: string; text: string }> }; compare?: { caption: string; head: string[]; rows: string[][] };
  places?: Array<{ href: string; label: string }>; placesTitle?: string; placeNote?: PageBlock[] }): Promise<PageDoc | null> {
  const [T, P] = await Promise.all([import('@/features/trackers/TrackerPage'), import('@/features/trackers/pages')]);
  const t = await T.trackerFacts();
  if (!t) return null;
  const f = t.f;
  const features = [...f.features].sort((a, b) => { const r = (s: string) => { const i = (x.lead ?? []).findIndex((l) => s.toLowerCase().startsWith(l.toLowerCase())); return i < 0 ? 99 : i; }; return r(a.title) - r(b.title); });
  const intents = P.trackerIntents(f).filter((i) => `/trackers/${i.slug}` !== x.path);
  return { page: x.path.slice(1), title: x.h1, eyebrow: x.kicker, h1: x.h1, lead: x.answer, dark: true, blocks: [
    ...(f.available ? [] : [{ t: 'b-trust', items: [f.launchNote] } as PageBlock]),
    { t: 'p', tone: 'small', text: `Prices before ${f.hst} HST. Nothing is charged to join.` },
    ...(x.placeNote ?? []),
    { t: 'b-head', kicker: 'Price', title: P.stage(f) === 'free' ? `Free for the first ${f.prices.freeFirst} pre-orders` : 'One price for the tracker, one for the install', lead: `${P.availability(f)}. Nothing is charged until we confirm your install.` },
    { t: 'b-prices', cards: T.priceCards(f), fine: `Prices are per tracker, one per car, before ${f.hst} HST.${f.installCents ? ` Everyone pays the ${money(f.installCents)} install, once per car.` : ''} The monthly service is ${P.monthlySentence(f)}, for vehicle owners and everyone else.${f.available ? '' : ` A pre-ordered tracker is installed by ${f.brand}.`}` },
    { t: 'b-head', kicker: 'What it does', title: 'See it, lock it, stop it, prove it', lead: 'Everything is worked from your phone or computer.' },
    { t: 'b-tiles', items: features.map((ft) => ({ title: ft.title, text: ft.text })) },
    ...(x.own ? [{ t: 'b-head', title: x.own.h, lead: x.own.p } as PageBlock, ...(x.own.steps ? [{ t: 'steps', items: x.own.steps.map(([title, body]) => ({ title, body })) } as PageBlock] : []),
      ...(x.own.points ? [{ t: 'b-tiles', items: x.own.points.map((p) => ({ title: p.title, text: p.text })) } as PageBlock] : [])] : []),
    ...(x.compare ? [{ t: 'b-head', kicker: 'Compare', title: x.compare.caption } as PageBlock, { t: 'table', head: x.compare.head, rows: x.compare.rows.map((r) => [r[0]!, ...r.slice(1)]) } as PageBlock] : []),
    { t: 'b-head', kicker: f.available ? 'Order' : 'Waitlist and pre-order', title: f.available ? 'Order your tracker' : 'Be first when trackers arrive' },
    { t: 'facts', rows: [['Product', f.name], ['What it is', 'GPS tracker with a remote kill switch (starter interrupt), door locking and alarm'], ['The tracker', P.PriceSentence(f)],
      ['Monthly service', `${P.monthlySentence(f).replace(/^./, (c) => c.toUpperCase())}. Everyone pays it`], ['Install', f.installCents ? `${money(f.installCents)} once per car` : 'Quoted for your car'],
      ['When', f.available ? 'Installs are open' : `${f.launchNote}. Waitlist and pre-orders are open`], ['Installed by', `${f.brand}, ${f.city}, Ontario`], ['Price today', P.priceShort(f)]] },
    { t: 'b-trust', items: ['Nothing charged to join', `Installed by ${f.brand}`, 'A person answers every sign-up', 'Price confirmed in writing first'] },
    { t: 'b-form', form: trackerForm(f, f.available ? 'Tell us how many cars. We reply with your install day and confirm the price before anything is billed.'
      : `${f.launchNote}. Leave your email and the number of cars: you hear first, and nothing is charged today.${P.stage(f) === 'free' ? ` The tracker is free for the first ${f.prices.freeFirst} pre-orders.` : ''}`, x.city) },
    ...(x.places?.length ? [{ t: 'b-head', kicker: 'Install near you', title: x.placesTitle ?? 'Tracker install by city', lead: `${f.brand} installs each tracker and checks that it works. Pick your city.` } as PageBlock,
      { t: 'links', items: x.places.map((l) => ({ label: l.label, to: l.href })) } as PageBlock] : []),
    { t: 'b-head', kicker: 'Questions', title: 'Answers, before you ask' }, { t: 'faq', items: x.faq },
    { t: 'b-head', kicker: 'More on the tracker', title: 'Pick the page that fits your car' },
    { t: 'b-tiles', items: [...(x.path === '/trackers' ? [] : [{ slug: '', kicker: 'The product', h1: `${f.name}: price and features` }]), ...intents.map((i) => ({ slug: i.slug, kicker: i.kicker, h1: i.h1 }))].slice(0, 9)
      .map((i) => ({ title: i.kicker, text: i.h1, to: i.slug ? `/trackers/${i.slug}` : '/trackers' })) },
    ...await promo('trackers', '')
  ] };
}

/** app/trackers, app/trackers/[slug], app/trackers/install and app/trackers/install/[place]. */
export async function trackersPage(path: string): Promise<PageDoc | null> {
  const [T, P, { TRACKER_PRODUCT: W, TRACKER_PLACE: WP }] = await Promise.all([import('@/features/trackers/TrackerPage'), import('@/features/trackers/pages'), import('@/features/site-pages/pages-b')]);
  const t = await T.trackerFacts();
  if (!t) return null;
  const f = t.f;
  if (path === '/trackers') return trackerDoc({ path, kicker: W.kicker, h1: W.h1, answer: P.productAnswer(f), faq: P.productFaq(f), lead: W.lead, own: W.own, compare: W.compare(f.name, f.brand), places: await T.installLinks(24), placesTitle: W.placesTitle });
  if (path === '/trackers/install') {
    const places = await (await import('@/features/tracker-product/data')).getInstallPlaces(120);
    return trackerDoc({ path, kicker: W.installKicker, h1: W.installH1, answer: W.installAnswer(f.brand, f.name, f.city, f.installCents ? money(f.installCents) : null), own: W.installOwn,
      faq: P.productFaq(f).filter((q) => /install|today|car\?|much/i.test(q.question)), lead: W.installLead, places: places.map((p) => ({ href: `/trackers/install/${p.slug}`, label: `Tracker install in ${p.name}` })), placesTitle: W.installPlaces,
      placeNote: places.length ? [] : [{ t: 'p', tone: 'small', text: W.installNone }, { t: 'links', items: [{ label: 'Contact us', to: '/contact' }] }] });
  }
  let m = /^\/trackers\/install\/([a-z0-9-]{2,80})$/.exec(path);
  if (m) {
    const h = await (await import('@/features/places/data')).getHub('rental', 'car-rental', m[1]!).catch(() => null);
    if (!h || h.redirect || !h.place) return null;
    const p = h.place;
    const km = h.delivery.km !== null && h.delivery.km !== undefined ? Math.round(h.delivery.km) : null;
    const near = h.nearby.filter((n) => n.kind === 'city' || n.kind === 'neighbourhood' || n.kind === 'area').slice(0, 12);
    const region = p.region_name ?? 'Ontario';
    const reach = !!h.delivery.in_reach;
    const install = f.installCents ? money(f.installCents) : null;
    return trackerDoc({ path, city: p.name, kicker: WP.kicker(p.name), h1: WP.h1(p.name), answer: WP.answer({ brand: f.brand, product: f.name, name: p.name, region, km, price: P.PriceSentence(f), everyone: P.everyone(f) }),
      own: WP.own(p.name, reach), faq: WP.faq({ name: p.name, reach, km, install, price: P.PriceSentence(f), hst: f.hst, available: f.available, launchNote: f.launchNote }), lead: ['Installed', 'Kill switch', 'Live GPS'],
      places: near.map((n) => ({ href: `/trackers/install/${n.slug}`, label: WP.link(n.name) })), placesTitle: WP.near(p.name),
      placeNote: [{ t: 'b-head', kicker: region, title: WP.glanceH(p.name) }, { t: 'facts', rows: WP.glance({ name: p.name, region, km, reach, airport: h.airport ? `${h.airport.name}, about ${Math.round(h.airport.km)} km` : null,
        price: P.PriceSentence(f), monthly: P.monthlySentence(f), install }).filter((r): r is [string, string] => !!r[1]) }] });
  }
  m = /^\/trackers\/([a-z0-9-]{3,60})$/.exec(path);
  const i = m ? P.trackerIntents(f).find((x) => x.slug === m![1]) : null;
  if (!i) return null;
  return trackerDoc({ path, kicker: i.kicker, h1: i.h1, answer: i.answer, own: i.section, compare: i.compare, faq: i.faq, lead: i.lead, places: await T.installLinks(12) });
}

/** features/seo/Shell.tsx SeoShell: the search page shell of renting vs owning. */
async function shell(x: { path: string; h1: string; lead: string[]; facts?: Array<[string, string]>; cars?: { title: string; want?: string }; faq?: Array<{ question: string; answer: string }>;
  links?: Array<{ href: string; label: string }>; linksTitle?: string; children?: PageBlock[] }): Promise<PageDoc> {
  return { page: x.path.slice(1), title: x.h1, h1: x.h1, lead: x.lead.filter(Boolean).join('\n\n'), dark: true, blocks: [
    ...(x.facts?.length ? [{ t: 'facts', rows: x.facts, dark: true } as PageBlock] : []),
    ...(x.cars ? (x.cars.want ? readyCars(x.cars.title, x.cars.want) : [{ t: 'cars', title: x.cars.title, limit: 9 } as PageBlock]) : []),
    { t: 'b-trust', items: TRUST_RENT },
    ...(x.children ?? []),
    ...await siteReviews(),
    ...(x.faq?.length ? [{ t: 'faq', title: 'Questions', items: x.faq } as PageBlock] : []),
    ...(x.links?.length ? [{ t: 'links', title: x.linksTitle ?? 'Related pages', items: x.links.map((l) => ({ label: l.label, to: l.href })) } as PageBlock] : []),
    ...await promo(null, x.path),
    cta('Pick a car, send a request.', 'No payment until we confirm the car and the price.')
  ] };
}

/** app/rent-vs-own (features/rent-vs-own/route.tsx): the hub, a model year, a model year in a city. */
export async function rentVsOwnPage(path: string): Promise<PageDoc | null> {
  if (path === '/rent-vs-own') {
    let rows: Array<{ path: string }> = [];
    try { rows = (((await rpc('sitemap_families', {})) ?? []) as unknown as Array<{ path: string }>); } catch { /* none */ }
    const models = rows.map((r) => /^\/rent-vs-own\/([^/]+)\/([^/]+)\/(\d{4})$/.exec(r.path)).filter(Boolean).map((m) => ({ href: m![0], label: `${m![3]} ${nameOfSlugs(m![1]!, m![2]!)}` })).slice(0, 300);
    return shell({ path, h1: 'Renting vs owning a car in Toronto', lead: ['The monthly cost of owning a popular model, line by line with sources, against renting one by the month.'], links: models, linksTitle: 'Models' });
  }
  const m = /^\/rent-vs-own\/([a-z0-9]+(?:-[a-z0-9]+)*)\/([a-z0-9]+(?:-[a-z0-9]+)*)\/((?:19|20)\d\d)(?:\/([a-z0-9]+(?:-[a-z0-9]+)*))?$/.exec(path);
  if (!m) return null;
  type Page = import('@/features/rent-vs-own/calc').OwnInputs & { make: string; model: string; year: number; make_slug: string; model_slug: string; city: { slug: string; name: string } | null; years: number[]; cities: Array<{ slug: string; name: string }> };
  const p = ((await rpc('rent_vs_own_page', { p_make: m[1]!, p_model: m[2]!, p_year: Number(m[3]), p_city: (m[4] ?? null) as string })) ?? null) as unknown as Page | null;
  if (!p) return null;
  const [{ ownLines }, { getMaintenance }, s] = await Promise.all([import('@/features/rent-vs-own/calc'), import('@/features/seo/depth-data'), getSettings()]);
  const maint = await getMaintenance(p.make, p.catalog?.vclass ?? null);
  const { lines, insurance, msrp } = ownLines({ ...p, maintenance: maint }, p.year);
  const total = lines.reduce((n, l) => n + l.monthly_cents, 0);
  const rent = p.rental?.monthly_cents ?? p.rental_any ?? null;
  const name = `${p.year} ${p.make} ${p.model}`;
  const where = p.city?.name ?? 'Toronto';
  const lead = [`What a ${name} costs to own each month in ${where}, line by line, and what renting one from ${s.brand_name} by the month costs instead. Every figure shows where it comes from; a figure no source gives is left out.`];
  if (rent && lines.length) lead.push(`Owning, before insurance: about ${money(total)} a month. Renting from ${s.brand_name}: from ${money(rent)} a month${p.rental ? ` for a ${p.make} ${p.model}` : ' for our lowest-priced car'}: maintenance and registration are ours, and third-party liability coverage is included.`);
  const faq = [...(lines.length ? [{ question: `How much does a ${name} cost to own each month?`, answer: `About ${money(total)} before insurance: ${lines.map((l) => `${l.label.toLowerCase()} ${money(l.monthly_cents)}`).join(', ')}.` }] : []),
    ...(rent ? [{ question: `How much is it to rent instead?`, answer: `From ${money(rent)} a month with ${s.brand_name}, before HST.` }] : [])];
  return shell({ path, h1: `${name}: renting vs owning${p.city ? ` in ${p.city.name}` : ''}`, lead,
    facts: [...(msrp ? [['MSRP', money(msrp)] as [string, string]] : []), ...(lines.length ? [['Owning, a month', `${money(total)} + insurance`] as [string, string]] : []), ...(rent ? [['Renting, a month', `from ${money(rent)}`] as [string, string]] : [])],
    cars: { title: 'Rent one by the month', want: `a ${p.make} ${p.model}` }, faq,
    links: [...p.years.filter((y) => y !== p.year).slice(0, 8).map((y) => ({ href: `/rent-vs-own/${p.make_slug}/${p.model_slug}/${y}`, label: `${y} ${p.make} ${p.model}: renting vs owning` })),
      ...p.cities.filter((c) => c.slug !== p.city?.slug).slice(0, 12).map((c) => ({ href: `/rent-vs-own/${p.make_slug}/${p.model_slug}/${p.year}/${c.slug}`, label: `${name} in ${c.name}` }))],
    children: [
      ...(lines.length ? [{ t: 'h', text: 'The monthly cost of owning' } as PageBlock, { t: 'table', head: ['Cost', 'A month', 'How', 'Source'], rows: [...lines.map((l) => [l.label, money(l.monthly_cents), l.basis, l.source]),
        ['Total, before insurance', money(total), '', ''], ...(rent ? [[`Renting from ${s.brand_name}`, `from ${money(rent)}`, 'The monthly rate on this site, before HST', s.brand_name]] : [])] } as PageBlock] : []),
      ...(insurance.length ? [{ t: 'h', text: 'Insurance, by age' } as PageBlock, { t: 'list', items: insurance.map((c) => `${c.scope.split('|')[0]}: about ${money(c.monthly_cents)} a month (${c.source})${c.note ? `. ${c.note}` : ''}`) } as PageBlock] : [])
    ] });
}

/** app/detailing and app/body-shop (features/places/ServicePage.tsx). */
export async function servicePage(v: 'detailing' | 'bodyshop'): Promise<PageDoc> {
  const [P, { COPY }, { isAutoService }, { genericPhoto }] = await Promise.all([import('@/features/places/data'), import('@/features/places/ServicePage'), import('@/features/places/copy'), import('@/features/vehicles/photo')]);
  const c = COPY[v];
  const [d, roots, s, known, terms, photo] = await Promise.all([P.getShopServices(v), P.getPlaceRoots(), getSettings(), P.placesKnown(['toronto']).catch(() => [] as string[]), P.getTerms(), genericPhoto(v, c.path)]);
  const arranged = v === 'bodyshop' ? terms.filter(isAutoService) : [];
  const home = known.includes('toronto') ? 'toronto' : null;
  const origin = d.origin.label === 'our location' ? 'our location' : 'central Toronto';
  const priced = d.services.map((x) => x.from_price_cents).filter((x): x is number => !!x);
  const price = priced.length ? `From ${money(Math.min(...priced))}; other work priced on request` : 'Price on request, for your car and the work';
  return { page: c.path.slice(1), title: c.label, h1: c.h1, lead: `${c.lead} We work in the Toronto area, within about ${d.reach_km} km of ${origin}.`, hero: stockPhoto(photo, photo?.alt ?? c.label), dark: true, blocks: [
    { t: 'b-buttons', items: [{ label: 'Rent a car meanwhile', to: c.rent[2] }] },
    ...answer(`${s.brand_name} offers ${c.label.toLowerCase()} in Toronto: ${d.services.map((x) => x.name.toLowerCase()).join(', ')}. ${price}. We work within about ${d.reach_km} km of ${origin}, and can deliver a rental car while yours is with us. Send a request below${s.phone_display ? ` or call ${s.phone_display}` : ''}.`,
      [['Services', d.services.map((x) => x.name).join(', ')], ['Price', price], ['Where', `The Toronto area, within about ${d.reach_km} km`], ['How to book', 'Send a request with your car and the work. We reply with a price before any work.'], ...(s.phone_display ? [['Phone', s.phone_display] as [string, string]] : [])]),
    cta(c.rent[0], c.rent[1], 'Rent a car', c.rent[2]),
    { t: 'h', text: 'What we do' },
    { t: 'b-tiles', items: d.services.map((x) => ({ title: x.name, text: x.description, points: [x.from_price_cents ? `From ${money(x.from_price_cents)}` : 'Price on request',
      ...(home ? x.terms.slice(0, 4).map((t) => `${t.title} in Toronto`) : [])] })) },
    ...(home && arranged.length ? [{ t: 'h', text: 'Mechanical work we arrange' } as PageBlock, { t: 'p', text: 'Request it and CarmaCars arranges it with a trusted shop or connect you with one, and you can rent a car from us while yours is in.' } as PageBlock,
      { t: 'links', items: arranged.map((t) => ({ label: `${t.title} in Toronto`, to: P.hubPath('bodyshop', t.slug, home) })) } as PageBlock] : []),
    { t: 'b-form', form: placeForm(v, { services: d.services.map((x) => x.name) }) },
    { t: 'h', text: 'Where we work' },
    ...(home ? [{ t: 'links', items: d.services.flatMap((x) => x.terms).slice(0, 12).map((t) => ({ label: `${t.title} in Toronto`, to: P.hubPath(v, t.slug, home) })) } as PageBlock] : []),
    ...(roots.cities.length ? [{ t: 'links', items: roots.cities.slice(0, 12).map((p) => ({ label: `${c.label} in ${p.name}`, to: P.hubPath(v, c.terms[0], p.slug) })) } as PageBlock] : []),
    ...await promo(v, `/${v}`)
  ] };
}

/** app/buy (features/vehicles/buy-index.tsx): every make. */
export async function buyIndexPage(): Promise<PageDoc> {
  const makes = ((await rpc('vehicle_makes', {})) as unknown as Array<{ slug: string; name: string; models: number }> | null) ?? [];
  return { page: 'buy', title: 'Buying a car', h1: 'Buying a car', lead: 'The figures, the recalls and the complaints of every make, model and year, and a week-long test drive: rent the car from us first.', dark: true, blocks: [
    { t: 'links', title: 'Makes', chips: true, items: makes.map((m) => ({ label: m.name, to: `/buy/${m.slug}` })) }, ...await promo(null, '/buy')] };
}
