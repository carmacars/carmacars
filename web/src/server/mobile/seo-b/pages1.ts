import 'server-only';
import type { PageBlock, PageDoc } from '@/features/mobile-api/contract';
import { fill, getSettings, getTokens, getTokensLite, type Tokens } from '@/lib/site';
import { money } from '@/lib/format';
import { rpc } from '@/lib/db/repo';
import { answer, articleBlocks, promo } from './kit';
import { business } from '../content-seo-a-parts';
import { chauffeurForm, careersForm, partnerForm, referralForm, softwareForm } from './forms';

// REQ-844 slice 1, pages B: the accident help, Turo, chauffeur, partner, software, place data, notes, guide and careers
// pages as blocks: the same loaders and words as each web page (named on each function).

const cta = (h: string, p: string, label = 'Find a car', to = '/cars'): PageBlock => ({ t: 'cta', title: h, body: p, label, to, tone: 'red' });

/** app/accident-help (features/accident-help/AccidentHelpPage.tsx): the hub, a city, an insurer. */
export async function accidentPage(path: string): Promise<PageDoc | null> {
  const A = await import('@/features/accident-help/content');
  let h1 = A.HUB_TITLE, lead = `Call 911 if anyone is hurt. Then call CarmaCars before anyone else about the car. ${A.CALL_SUB}`;
  let m: RegExpExecArray | null;
  let city: ReturnType<typeof A.findCity> = null, extra: typeof A.STEPS = [];
  if ((m = /^\/accident-help\/(?:in\/([a-z0-9-]+)|situation)\/([a-z0-9-]+)$/.exec(path))) {
    city = m[1] ? A.findCity(m[1]) : null; const x = A.findScenario(m[2]!); if (!x || (m[1] && !city)) return null;
    h1 = A.scenarioTitle(x.name, city?.name); lead = A.scenarioLead(x.lead, city?.name); extra = x.extra;
  } else if ((m = /^\/accident-help\/in\/([a-z0-9-]+)$/.exec(path))) { city = A.findCity(m[1]!); if (!city) return null; h1 = A.cityTitle(city.name); lead = A.cityLead(city.name); }
  else if ((m = /^\/accident-help\/insurer\/([a-z0-9-]+)$/.exec(path))) { const i = A.findInsurer(m[1]!); if (!i) return null; h1 = A.insurerTitle(i.name); lead = A.insurerLead(i.name); }
  else if (path !== A.ACCIDENT_HUB) return null;
  const s = await getSettings();
  const W = A.ACCIDENT_WORDS;
  return { page: path.slice(1), title: h1, h1, lead: A.CALL_SUB, dark: true, blocks: [
    ...(s.phone ? [{ t: 'b-buttons', items: [{ label: W.call(s.phone_display), to: `tel:${s.phone}`, primary: true }] } as PageBlock] : []),
    ...answer(lead, A.answerRows(s.brand_name), W.short),
    { t: 'h', text: W.steps }, { t: 'steps', items: [...extra, ...A.STEPS].map((x) => ({ title: x.title, body: x.text })) },
    { t: 'faq', title: W.faq, items: [...A.FAQ] },
    { t: 'h', text: W.where },
    { t: 'links', items: A.ACCIDENT_CITIES.map((c) => ({ label: W.city(c.name), to: A.cityPath(c.slug) })) },
    { t: 'links', items: A.ACCIDENT_SCENARIOS.map((x) => ({ label: `Car accident: ${x.name}${city ? ` in ${city.name}` : ''}`, to: city ? A.cityScenarioPath(city.slug, x.slug) : A.scenarioPath(x.slug) })) },
    { t: 'links', items: A.ACCIDENT_INSURERS.map((i) => ({ label: W.insurer(i.name), to: A.insurerPath(i.slug) })) },
    { t: 'links', items: [{ label: A.HUB_TITLE, to: A.ACCIDENT_HUB }, { label: 'Insurance replacement rentals', to: '/car-rental/insurance-replacement' }, { label: 'Our body shop', to: '/body-shop' }] }
  ] };
}

/** app/turo-problems (features/turo-pages/TuroPage.tsx). */
export async function turoPage(path: string): Promise<PageDoc | null> {
  const T = await import('@/features/turo-pages/content');
  const slug = /^\/turo-problems\/([a-z0-9-]+)$/.exec(path)?.[1];
  const page = slug ? T.findTuroPage(slug) : null;
  if (slug ? !page : path !== T.TURO_HUB) return null;
  const [t, s] = await Promise.all([getTokensLite(), getSettings()]);
  const F = (x: string) => fill(x, t);
  const h1 = page ? page.h1 : T.TURO_HUB_TITLE;
  const lead = F(page ? page.lead : T.HUB_LEAD);
  return { page: path.slice(1), title: page ? page.title : T.TURO_HUB_TITLE, h1, lead, dark: true, blocks: [
    ...answer(lead, (page ? page.rows : T.HUB_ROWS).map(([k, v]) => [F(k), F(v)] as [string, string])),
    ...(page ? page.sections.flatMap((x): PageBlock[] => [{ t: 'h', text: F(x.heading) }, ...x.paras.map((p): PageBlock => ({ t: 'p', text: F(p) }))]) : []),
    { t: 'faq', title: 'Questions people ask', items: (page ? page.faq : T.HUB_FAQ).map((q) => ({ question: F(q.question), answer: F(q.answer) })) },
    ...(page && page.sources.length ? [{ t: 'h', text: 'Sources', level: 3 } as PageBlock, { t: 'p', tone: 'small', text: 'Pages we read on December 4, 2026. Policies change, so check the page itself.' } as PageBlock,
      { t: 'links', items: page.sources.map((x) => ({ label: x.label, to: x.url })) } as PageBlock] : []),
    { t: 'h', text: 'More on this', level: 3 },
    { t: 'links', items: [...(page ? [{ label: T.TURO_HUB_TITLE, to: T.TURO_HUB }] : []), ...T.TURO_PAGES.filter((x) => x.slug !== page?.slug).map((x) => ({ label: x.title, to: T.turoPath(x.slug) })),
      { label: 'Rental guides', to: T.GUIDES_HUB }, { label: `Requirements to rent from ${s.brand_name}`, to: '/requirements' }, { label: 'How it works', to: '/how-it-works' }, { label: 'Cancellation policy', to: '/cancellation-policy' }] },
    { t: 'p', tone: 'small', text: `${s.brand_name} is not part of Turo. Turo is a trademark of its owner. This page is general information, not legal or insurance advice.` },
    // REQ-170, REQ-076: the business block and every offer, as on the website
    ...await business(), ...await promo(null, path)
  ] };
}

/** app/chauffeur, app/chauffeur/request and app/chauffeur/[slug] (features/chauffeur-owner/ChauffeurOwnerPage.tsx). */
export async function chauffeurPage(path: string, query: URLSearchParams): Promise<PageDoc | null> {
  const { CHAUFFEUR: W } = await import('@/features/site-pages/pages-b');
  const load = async () => (await rpc('chauffeur_services', {})) as unknown as import('@/features/chauffeur/schema').ChauffeurServices;
  if (path === '/chauffeur') {
    const [s, t, c] = await Promise.all([getSettings(), getTokens(), load()]);
    const low = c.vehicles.length ? Math.min(...c.vehicles.map((v) => v.rate_3plus_cents)) : null;
    return { page: 'chauffeur', title: 'Chauffeur service', h1: W.h1, lead: fill(W.lead, t), dark: true, blocks: [
      ...(low !== null ? answer(W.answer(s.brand_name, s.city, money(low), c.min_hours, s.phone_display), [...W.rows(c.vehicles.map((v) => `${v.name} (up to ${v.passengers})`).join(', '), money(low), c.min_hours),
        ...(s.phone_display ? [['Phone', s.phone_display] as [string, string]] : [])]) : []),
      { t: 'h', text: W.listH }, { t: 'b-buttons', items: [{ label: W.request, to: '/chauffeur/request', primary: true }] },
      { t: 'b-tiles', items: c.vehicles.map((v) => ({ title: v.name, text: W.passengers(v.passengers, v.kind === 'chauffeur_rental' && v.rentals.some((r) => r.path)),
        points: [`${W.rate2}: ${money(v.rate_2h_cents)} ${W.anHour}`, `${W.rate3}: ${money(v.rate_3plus_cents)} ${W.anHour}`,
          ...(v.rentals.some((r) => r.path) ? [`${W.driveIt}${v.rentals.filter((r) => r.path).map((r) => r.name).join(', ')}`] : [])], to: `/chauffeur/request?vehicle=${v.slug}` })) },
      { t: 'p', tone: 'small', text: W.fine },
      { t: 'h', text: W.howH }, { t: 'steps', items: W.steps.map(([title, body]) => ({ title, body })) },
      { t: 'cta', label: W.request, to: '/chauffeur/request' },
      ...await promo('chauffeur', '/chauffeur')
    ] };
  }
  if (path === '/chauffeur/request') {
    const c = await load();
    return { page: 'chauffeur/request', title: 'Request a chauffeur', h1: W.requestH1, lead: W.requestLead, dark: true, blocks: [{ t: 'b-form', form: chauffeurForm(c, query.get('vehicle')) }] };
  }
  const slug = /^\/chauffeur\/([a-z0-9-]+)$/.exec(path)?.[1];
  if (!slug) return null;
  const C = await import('@/features/chauffeur-owner/content');
  if (!C.resolve('chauffeur', slug)) return null;
  const [{ specFor }, { familyTokens, CHAUFFEUR_STEPS }] = await Promise.all([import('@/features/chauffeur-owner/page-meta'), import('@/features/chauffeur-owner/ChauffeurOwnerPage')]);
  const spec = specFor('chauffeur', slug);
  const { t, c } = await familyTokens('chauffeur');
  const F = (x: string) => fill(x, t);
  const lead = F(spec.lead);
  const low = c && c.vehicles.length ? Math.min(...c.vehicles.map((v) => v.rate_3plus_cents)) : null;
  const rows: Array<[string, string]> = [...(c && c.vehicles.length ? [['Vehicles', c.vehicles.map((v) => `${v.name} (up to ${v.passengers})`).join(', ')] as [string, string]] : []),
    ...(low !== null && Number.isFinite(low) ? [['Price from', `${money(low)} an hour for 3 hours or more, before HST`] as [string, string]] : []),
    ['Minimum', `${t.chMin} hours`], ['How to book', 'Send a request with the date, time and route. We confirm the vehicle and the price before you pay.']];
  return { page: path.slice(1), title: F(spec.h1), h1: F(spec.h1), lead, dark: true, blocks: [
    ...answer(lead, rows),
    ...spec.sections.flatMap((x): PageBlock[] => [{ t: 'h', text: F(x.h) }, { t: 'p', text: F(x.p) }]),
    { t: 'cta', label: 'Request a chauffeur', to: '/chauffeur/request' },
    { t: 'h', text: 'How booking works' }, { t: 'steps', items: CHAUFFEUR_STEPS.map(([title, body]) => ({ title, body })) },
    { t: 'faq', title: 'Questions people ask', items: spec.faq.map((q) => ({ question: F(q.question), answer: F(q.answer) })) },
    { t: 'h', text: 'More about our chauffeur service' },
    { t: 'links', items: C.CHAUFFEUR_INTENTS.map((i) => ({ label: F(i.kicker), to: C.chauffeurPath(i.slug) })) },
    { t: 'links', items: C.FAMILY_CITIES.map((x) => ({ label: `Chauffeur in ${x.name}`, to: C.chauffeurCityPath(x.slug) })) },
    { t: 'links', items: [{ label: 'The chauffeur service', to: C.CHAUFFEUR_HUB }] }
  ] };
}

/** app/partners: the referral program (body shops, tow trucks) and the rental company program (hub, intent, place, apply). */
export async function partnersPage(path: string, query: URLSearchParams): Promise<PageDoc | null> {
  if (path === '/partners/body-shops' || path === '/partners/tow-trucks') {
    const [{ VARIANTS, partnerFaq, partnerSteps, PARTNER_WORDS: W }, { rateWords }] = await Promise.all([import('@/features/referral/PartnerLanding'), import('@/features/referral/model')]);
    const v = VARIANTS[path === '/partners/body-shops' ? 'body-shops' : 'tow-trucks'];
    const p = ((await rpc('referral_program_public', {}, { role: 'anon' }).catch(() => null)) as unknown as { flat_cents: number } | null) ?? { flat_cents: 5000 };
    const rate = rateWords('flat', p.flat_cents, 0);
    return { page: path.slice(1), title: v.h1, h1: v.h1, lead: v.lead, dark: true, blocks: [
      { t: 'h', text: W.howH }, { t: 'p', tone: 'muted', text: W.howLead },
      { t: 'steps', items: partnerSteps(v, rate).map(([h, b]) => ({ title: h.replace(/\.$/, ''), body: b.replace(/^[,\s]+/, '') })) },
      { t: 'alert', tone: 'ok', title: W.rate(rate), body: W.rateBody },
      { t: 'h', text: W.joinH }, { t: 'p', tone: 'muted', text: W.joinLead },
      { t: 'b-form', form: referralForm(v.kind, v.noun) },
      { t: 'faq', title: W.faqH, items: partnerFaq(v, rate) }, { t: 'p', tone: 'small', text: W.fine },
      cta(W.ctaH, W.ctaP, 'Contact us', '/contact')
    ] };
  }
  const P = await import('@/features/partner-pages/content');
  const { PARTNER_HUB_WORDS: W } = await import('@/features/site-pages/pages-b');
  if (path === P.PARTNER_HUB) {
    const [t0, roots] = await Promise.all([getTokens(), (await import('@/features/partner-pages/data')).partnerRoots()]);
    const t: Tokens = { ...(t0 as Tokens), place: 'the US and Canada' };
    const main = P.PARTNER_INTENTS[0]!.slug;
    return { page: path.slice(1), title: 'Partner program', h1: W.h1, lead: W.lead(t.brand ?? 'CarmaCars'), dark: true, blocks: [
      { t: 'cta', label: W.apply, to: P.PARTNER_APPLY },
      { t: 'h', text: W.intentsH }, { t: 'links', items: P.PARTNER_INTENTS.map((i) => ({ label: fill(i.kicker, t), to: P.partnerPath(i.slug) })) },
      ...(['CA', 'US'] as const).flatMap((c): PageBlock[] => {
        const list = roots.filter((r) => r.country === c);
        const head = list.find((r) => r.kind === 'country');
        return list.length ? [{ t: 'h', text: W.countryH(c) }, { t: 'links', items: [...(head ? [{ label: W.allOf(head.name), to: P.partnerPath(main, head.slug) }] : []),
          ...list.filter((r) => r.kind === 'province').map((r) => ({ label: r.name, to: P.partnerPath(main, r.slug) }))] }] : [];
      })
    ] };
  }
  if (path === P.PARTNER_APPLY) {
    const from = /^\/[a-z0-9/-]{1,180}$/.test(query.get('from') ?? '') ? query.get('from')! : '';
    return { page: path.slice(1), title: W.applyH1, h1: W.applyH1, lead: W.applyLead, dark: true, blocks: [{ t: 'b-form', form: partnerForm(from) }] };
  }
  const m = /^\/partners\/rental-companies\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?$/.exec(path);
  const intent = m ? P.findIntent(m[1]!) : null;
  if (!m || !intent) return null;
  const place = m[2] ? await (await import('@/features/partner-pages/data')).partnerPlace(m[2]).catch(() => null) : null;
  if (m[2] && !place) return null;
  const { depth } = await import('./kit');
  const t0 = await getTokens();
  const label = place ? P.placeLabel(place) : 'the US and Canada';
  const t: Tokens = { ...(t0 as Tokens), place: label };
  const F = (x: string) => fill(x, t);
  const data = { intent, place, base: t.brand ?? 'CarmaCars', served: `${t.city ?? 'Toronto'} and the area` };
  const sections = P.pageSections(data).map((s) => ({ ...s, heading: F(s.heading), paras: s.paras.map(F) }));
  const faq = P.pageFaq(data).map((q) => ({ question: F(q.question), answer: F(q.answer) }));
  const apply = `${P.PARTNER_APPLY}?from=${encodeURIComponent(path)}`;
  return { page: path.slice(1), title: F(intent.h1), h1: F(intent.h1), lead: F(intent.lead), dark: true, blocks: [
    { t: 'cta', label: W.apply, to: apply },
    ...depth({ sections, faq, attributions: place ? ['Place data: GeoNames (CC BY 4.0), OpenStreetMap contributors (ODbL) and the US Census Gazetteer'] : [], words: 0 }, true),
    cta('Put your cars in front of renters', 'Apply in a few minutes. No listing fee, and no promise of volume: earnings depend on the bookings your cars get.', W.apply, apply),
    { t: 'h', text: `More for rental companies${place ? ` in ${label}` : ''}` },
    { t: 'links', items: [...P.PARTNER_INTENTS.filter((i) => i.slug !== intent.slug).map((i) => ({ label: F(i.kicker), to: P.partnerPath(i.slug, place?.slug) })), { label: 'The partner program', to: P.PARTNER_HUB }] }
  ] };
}

/** app/rental-software (features/software/content.ts). */
export async function softwarePage(): Promise<PageDoc> {
  const { FAQ, FEATURES, PORTALS, SOFTWARE } = await import('@/features/software/content');
  return { page: 'rental-software', title: 'Car rental software', eyebrow: 'For rental companies', h1: SOFTWARE.h1, lead: SOFTWARE.lead, dark: true, blocks: [
    { t: 'p', tone: 'small', text: 'White-label: your name, logo, colours and domain.' },
    { t: 'p', tone: 'lead', text: SOFTWARE.answer },
    { t: 'b-trust', items: ['Your brand on every page and email', 'A portal for every role', 'Settings, not code changes', 'Run daily by our own rental company'] },
    { t: 'b-head', kicker: 'Portals', title: 'One platform, a portal for everyone', lead: 'Renters, the owners who supply cars, every staff role and the owners of the business each get their own.' },
    { t: 'b-tiles', items: PORTALS.map((p) => ({ title: p.name, text: p.who, points: p.points })) },
    { t: 'b-head', kicker: 'Features', title: 'What it does for you', lead: 'The work a rental company does every day, done in one place.' },
    { t: 'b-tiles', items: FEATURES.map((f) => ({ title: f.title, text: f.text, points: f.points })) },
    { t: 'b-head', kicker: 'Questions', title: 'Answers, before you ask' }, { t: 'faq', items: FAQ },
    { t: 'b-head', kicker: 'Pricing', title: 'Pricing for your fleet', lead: 'Tell us about your company. A person replies with pricing and a time for a walkthrough.' },
    { t: 'b-form', form: softwareForm }
  ] };
}

/** app/place-data. */
export async function placeDataPage(): Promise<PageDoc> {
  const [{ PLACE_DATA: W }, s] = await Promise.all([import('@/features/site-pages/pages-b'), getSettings()]);
  return { page: 'place-data', title: W.h1, h1: W.h1, lead: W.lead, dark: true, blocks: [
    { t: 'h', text: 'GeoNames', level: 3 }, { t: 'p', text: W.geonames }, { t: 'h', text: 'OpenStreetMap', level: 3 }, { t: 'p', text: W.osm(s.public_email) },
    { t: 'h', text: 'US Census Bureau', level: 3 }, { t: 'p', text: W.census }, { t: 'h', text: 'What we add', level: 3 }, { t: 'p', text: W.ours },
    { t: 'links', items: [{ label: 'GeoNames', to: 'https://www.geonames.org/' }, { label: 'Creative Commons Attribution 4.0', to: 'https://creativecommons.org/licenses/by/4.0/' },
      { label: '© OpenStreetMap contributors', to: 'https://www.openstreetmap.org/copyright' }, ...(s.public_email ? [{ label: s.public_email, to: `mailto:${s.public_email}` }] : []), { label: W.more, to: '/car-rental' }] }
  ] };
}

const day = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(iso));

/** app/notes and app/notes/[slug] (REQ-824). */
export async function notesPage(path: string): Promise<PageDoc | null> {
  const [{ NOTES_WORDS: W }, { publishedNotes, publishedNote }, { bylineOf }] = await Promise.all([import('@/features/site-pages/pages-b'), import('@/server/notes'), import('@/features/notes/byline')]);
  if (path === '/notes') {
    const posts = await publishedNotes();
    return { page: 'notes', title: W.h1, h1: W.h1, lead: W.lead, dark: true, blocks: [
      // REQ-1323: with no note yet the page says so and links to the guides, as the website does (not a blank page)
      ...(posts.length ? [] : [{ t: 'p', tone: 'muted', text: [`${W.none} `, { label: 'Guides to renting', to: '/guides' }] } as PageBlock]),
      { t: 'links', items: posts.map((p) => ({ label: p.title, to: `/notes/${p.slug}`,
        note: `${bylineOf(p.personaId)}, ${p.publishedAt ? day(p.publishedAt) : ''}. ${p.description}` })) }] };
  }
  const slug = /^\/notes\/([a-z0-9-]+)$/.exec(path)?.[1];
  const p = slug ? await publishedNote(slug) : null;
  if (!p) return null;
  const { render } = await import('@/features/guides/markdown');
  return { page: path.slice(1), title: p.title, h1: p.title, lead: `${bylineOf(p.personaId)}. ${p.publishedAt ? day(p.publishedAt) : ''}.`, dark: true, blocks: articleBlocks(render(p.bodyMd, { idPrefix: 'n' }).html) };
}

/** app/guides/[slug]: the guide, its related links, questions and the call to rent. */
export async function guidePage(path: string): Promise<PageDoc | null> {
  const slug = /^\/guides\/([a-z0-9-]+)$/.exec(path)?.[1];
  if (!slug) return null;
  const [{ getArticle }, { render }] = await Promise.all([import('@/features/seo/data'), import('@/features/guides/markdown')]);
  const a = await getArticle(slug);
  if (!a) return null;
  const [t, s] = await Promise.all([getTokens(), getSettings()]);
  const F = (x: string) => fill(x, t);
  const html = render(F(a.body_md), { idPrefix: 'g' });
  return { page: path.slice(1), title: F(a.title), h1: F(a.title), lead: [a.summary ? F(a.summary) : '', `By ${a.author_name ?? `the ${s.brand_name} team`}. Updated ${day(a.updated_at)}.`].filter(Boolean).join('\n\n'), dark: true, blocks: [
    ...articleBlocks(html.html),
    ...(a.links.length ? [{ t: 'links', title: 'Related', items: a.links.map((l) => ({ label: l.label, to: l.href })) } as PageBlock] : []),
    ...(a.related.length ? [{ t: 'links', title: 'More guides', items: a.related.map((r) => ({ label: F(r.title), to: r.path })) } as PageBlock] : []),
    ...(a.faq.length ? [{ t: 'faq', title: 'Questions', items: a.faq.map((q) => ({ question: F(q.question), answer: F(q.answer) })) } as PageBlock] : []),
    // REQ-170, REQ-076: the business block and every offer, as on the website
    ...await business(), ...await promo(null, a.path),
    cta('Ready to rent?', 'Pick a car and send a request. No payment until we confirm.')
  ] };
}

/** app/careers/[slug] and app/careers/[slug]/apply (a filled role: the Sales application instead). */
export async function careersPage(path: string, query: URLSearchParams): Promise<PageDoc | null> {
  const m = /^\/careers\/([a-z0-9-]+)(\/apply)?$/.exec(path);
  if (!m || ['book', 'interview', 'sales-yes'].includes(m[1]!)) return null;
  const [{ rolePage, closedRole }, { employmentWords }, { ROLE: W }] = await Promise.all([import('@/server/careers'), import('@/features/careers/model'), import('@/features/site-pages/pages-b')]);
  const r = await rolePage(m[1]!);
  if (!r) {
    const c = await closedRole(m[1]!);
    if (!c) return null;
    if (m[2] && c.sales) return careersPage(`/careers/${c.sales.slug}/apply`, query);
    return { page: path.slice(1), title: c.title, h1: c.title, lead: W.filledLead, dark: true, blocks: c.sales
      ? [{ t: 'h', text: W.salesH }, { t: 'p', text: c.sales.summary }, { t: 'p', tone: 'muted', text: c.sales.pay_text }, { t: 'cta', label: `Apply for ${c.sales.title}`, to: `/careers/${c.sales.slug}/apply?src=referral&from=${c.slug}` }]
      : [{ t: 'links', items: [{ label: W.seeRoles, to: '/careers' }] }] };
  }
  const src = query.get('src');
  if (m[2]) return { page: path.slice(1), title: `Apply: ${r.short_title}`, h1: W.applyH1(r.title), lead: W.applyLead(r.pay_text, r.location), blocks: [{ t: 'b-form', form: careersForm(r, src) }] };
  const d = r.details;
  const apply = `/careers/${r.slug}/apply${src ? `?src=${encodeURIComponent(src)}` : ''}`;
  return { page: path.slice(1), title: r.short_title, h1: r.title, lead: r.summary, dark: true, blocks: [
    { t: 'facts', title: W.glance, rows: [[W.where, r.location], [W.type, employmentWords(r.employment_types)], [W.pay, r.pay_text]] },
    { t: 'cta', label: W.applyNow, to: apply }, { t: 'p', tone: 'small', text: W.minutes },
    ...(d.about ? [{ t: 'p', tone: 'lead', text: d.about } as PageBlock] : []),
    ...(d.duties?.length ? [{ t: 'h', text: W.duties, level: 3 } as PageBlock, { t: 'list', items: d.duties } as PageBlock] : []),
    ...(d.requirements?.length ? [{ t: 'h', text: W.needs, level: 3 } as PageBlock, { t: 'list', items: d.requirements } as PageBlock] : []),
    ...(d.hours ? [{ t: 'h', text: W.hours, level: 3 } as PageBlock, { t: 'p', text: d.hours } as PageBlock] : []),
    { t: 'h', text: W.payH, level: 3 }, d.pay_detail?.length ? { t: 'list', items: d.pay_detail } : { t: 'p', text: r.pay_text },
    ...(d.test_task ? [{ t: 'h', text: W.test, level: 3 } as PageBlock, { t: 'p', text: d.test_task } as PageBlock] : []),
    { t: 'h', text: W.howH, level: 3 }, { t: 'steps', items: W.how(r.remote, !!d.test_task).map(([title, body]) => ({ title, body })) },
    { t: 'cta', label: W.applyFor, to: apply }
  ] };
}
