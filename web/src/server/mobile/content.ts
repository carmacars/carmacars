import { PLAN_COVERS } from '@/features/protection/plan-covers';
import 'server-only';
import { factsUpdated } from '@/features/seo/lastmod';
import { contentEpoch } from '@/features/seo/facts';
import type { PageBlock, PageDoc, PageId, PageLink, Photo, Rich } from '@/features/mobile-api/contract';
import { isCutoutKey } from '@/lib/cutout-sizes';
import { block, deliveryFrom, faqItems, fill, getBlocks, getCutouts, getFacts, getFleet, getSettings, getTokens, listItems, photoUrl, siteUrl, slotPhoto, type Tokens } from '@/lib/site';
import { appScene, slotScene, type SiteCutout } from '@/lib/slot-cars';
import type { CarRow, FaqItem, SlotPhoto } from '@/lib/types';
import { rpc } from '@/lib/db/repo';
import { money } from '@/lib/format';
import { MONTHS } from '@/lib/dates';
import {
  ABOUT, CONTACT_FORM, DELIVERY, DELIVERY_ANSWER, DELIVERY_RULES, DELIVERY_STEPS, FAQ_SEARCH, GUIDE_TOPIC, HEADS, HOME, HOME_AREAS, HOME_FACTS, HOW, HOW_AFTER, HOW_CONSENTS,
  CRUMB, HOW_DETAIL, LEGAL, LEGAL_SIDE, OWNERS, OWNER_FACTS, OWNER_MODES, OWNER_MONEY, OWNER_STEPS, REQ_COVERAGE, REQ_DEPOSIT, REQ_DRIVERS, REQ_FEES, REQ_PAGE, REQ_RULES, REVIEWS, type Rows
} from '@/features/site-pages/copy';
import { htmlBlocks } from '@/features/legal/blocks';
import { answer, ctaBand, services, shellBlocks, sticky } from './content-seo-a-parts';

// The public pages as blocks for the app (REQ-844): the same data and the same words the website's pages read
// (src/app/<page>/page.tsx, src/features/site-pages/copy.ts), section by section in the website's order, drawn natively by
// apps/carmacars-native/src/ui/page.tsx.

type Step = { title: string; body: string; who: string };
type Opt = { title: string; body: string };
/** A section photo with the fleet's cutouts on its plate, as the site's SlotCars (REQ-1039, Dec 12: the app showed the sample car). */
const scened = (slot: string, p: SlotPhoto | null, cutouts: readonly SiteCutout[], o: { rotate?: boolean; offset?: number; parade?: boolean }): Photo | null => {
  const base = photo(p); if (!base) return null;
  // REQ-1039: a phone draws a car about 300 pt wide, so each cutout comes as the 960 px WebP (REQ-939 cutout route), not
  // the full PNG (up to 830 KiB): the parade loads every car with a cutout
  const car = (path: string) => (isCutoutKey(path) ? `${siteUrl()}/cutout/960/${path}` : photoUrl(path));
  const sc = appScene(slotScene(slot, p, cutouts, o), car);
  return sc ? { ...base, scene: { ...sc, plate: siteUrl() + sc.plate } } : base;
};
/** REQ-1320: the app needs a whole address, also for a picture that comes with the site (/site-plates/...). */
const whole = (u: string) => (u.startsWith('/') ? siteUrl() + u : u);
const photo = (p: SlotPhoto | null): Photo | null => (p ? { url: whole(photoUrl(p.tall?.path ?? p.wide.path)), alt: p.alt, width: p.tall?.width ?? p.wide.width, height: p.tall?.height ?? p.wide.height } : null);
const rows = (r: Rows, F: (x: string) => string): Array<[string, string]> => r.map(([k, v]) => [F(k), F(v)]);
const faqOf = (items: FaqItem[], F: (x: string) => string) => items.map((q) => ({ question: F(q.question), answer: F(q.answer) }));
const go = (label: string, to: string): PageBlock => ({ t: 'links', go: true, items: [{ label, to }] });
const tel = (e164: string | null | undefined, shown: string | null | undefined): Rich => (e164 ? [{ label: shown ?? e164, to: `tel:${e164}` }] : shown ?? '');
const mail = (a: string): Rich => [{ label: a, to: `mailto:${a}` }];
/** The car names of a table cell, each a link to its car (the website links every name). */
const carLinks = (cars: CarRow[]): Rich => cars.flatMap((c, i): Array<string | PageLink> => [...(i > 0 ? [', '] : []), { label: `${c.make} ${c.model}`, to: `/cars/${c.slug}` }]);

/** components/Reviews.tsx: our renters' reviews, then the Google part, each with its honest empty state. */
async function reviews(): Promise<PageBlock> {
  type R = { rating: number; title: string | null; body: string | null; reviewer_first_name: string | null; vehicle_label: string | null; review_month: string | null; staff_reply: string | null };
  const [list, s] = await Promise.all([rpc('public_reviews', { p_limit: 6, p_offset: 0 }).catch(() => []), getSettings()]);
  const month = (iso: string | null) => (iso ? `${MONTHS[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}` : '');
  const link = s.google_place_id ? `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(s.google_place_id)}` : null;
  return { t: 'reviews', emptyTitle: REVIEWS.emptyH, empty: REVIEWS.empty,
    items: ((list ?? []) as unknown as R[]).map((r) => ({ rating: r.rating, title: r.title, body: r.body, by: r.reviewer_first_name, meta: [r.vehicle_label, month(r.review_month)].filter(Boolean).join(', '),
      reply: r.staff_reply ? `Reply from ${s.brand_name}: ${r.staff_reply}` : null })),
    google: { source: REVIEWS.source, emptyTitle: REVIEWS.gEmptyH, empty: REVIEWS.gEmpty, foot: REVIEWS.gFoot, link: link ? { label: REVIEWS.gAll, to: link } : null } };
}

async function build(page: PageId, t: Tokens, F: (x: string) => string): Promise<Omit<PageDoc, 'page'> | null> {
  switch (page) {
    case 'home': {
      const [{ getEntityFacts }, { keyFacts, summary }, { homeAreaLinks }, { getSeoPages }] = await Promise.all([import('@/features/seo/facts'), import('@/features/seo/llms'), import('@/features/home/area-links'), import('@/features/seo/data')]);
      const [s, f, faq, steps, reqs, cover, hero, deliv, owner, ef, pages] = await Promise.all([getSettings(), getFacts(), faqItems('home.faq'), listItems<Step>('home.how_steps'),
        listItems<{ label: string; text: string }>('home.requirements'), listItems<Opt>('home.coverage_options'), slotPhoto('home.hero'), slotPhoto('home.delivery'), slotPhoto('home.owner'),
        getEntityFacts(), getSeoPages().catch(() => [])]);
      const cutouts = await getCutouts().catch(() => [] as SiteCutout[]);
      const airports = f.airports.map((a) => a.name.replace(/ (International|Toronto City) Airport$/, '')).join(' and ');
      const areas = homeAreaLinks(pages);
      return { title: s.brand_name, logo: true, eyebrow: `Car rental in ${s.city}`, h1: s.tagline ?? s.brand_name, lead: F(HOME.lead), hero: scened('home.hero', hero, cutouts, { rotate: true }), dark: true, blocks: [
        { t: 'search' },
        { t: 'facts', rows: rows(HOME_FACTS, F), dark: true },
        ...answer(summary(ef), keyFacts(ef), ef.updated),
        { t: 'cars', title: HOME.fleetH, lead: F(HOME.fleetLead), limit: 7 },
        { t: 'h', text: HOME.howH }, { t: 'p', text: HOME.howLead, tone: 'lead' }, go('The full walkthrough', '/how-it-works'),
        { t: 'steps', items: steps.map((x) => ({ title: x.title, body: F(x.body), who: x.who })) },
        { t: 'band', title: HOME.deliveryH, body: HOME.deliveryLead, photo: scened('home.delivery', deliv, cutouts, { rotate: true, offset: 9 }), tone: 'dark', facts: [['Each way', F('From {{delMin}}')], ['Airports', airports]], note: HOME.deliveryNote, link: { label: 'How delivery works', to: '/delivery' } },
        { t: 'h', text: HOME.reqH }, { t: 'facts', rows: reqs.map((r) => [r.label, F(r.text)]) }, go('Requirements in full', '/requirements'),
        { t: 'h', text: HOME.coverH }, { t: 'p', text: HOME.coverLead }, { t: 'options', items: cover.map((o) => ({ title: o.title, body: F(o.body) })) }, { t: 'p', text: F(HOME.coverNote), tone: 'small' },
        { t: 'band', title: HOME.ownerH, body: F(HOME.ownerLead), photo: scened('home.owner', owner, cutouts, { parade: true }), tone: 'red', link: { label: 'List your car', to: '/list-your-car' } },
        { t: 'h', text: HOME.reviewsH }, await reviews(),
        ...(areas.places.length || areas.uses.length ? [{ t: 'h', text: HOME_AREAS.h } as PageBlock, go(HOME_AREAS.all, '/car-rental'),
          ...(areas.places.length ? [{ t: 'links', chips: true, items: areas.places.map((p) => ({ label: `Car rental in ${p.name.replace(/ \(.*\)$/, '')}`, to: p.path })) } as PageBlock] : []),
          ...(areas.uses.length ? [{ t: 'links', chips: true, items: areas.uses.map((p) => ({ label: p.name, to: p.path })) } as PageBlock] : [])] : []),
        { t: 'h', text: HOME.faqH }, go('All questions', '/faq'), { t: 'faq', items: faqOf(faq, F) },
        { t: 'cta', title: t.carma, body: HOME.cta, label: 'Find a car', to: '/cars', tone: 'red' }
      ] };
    }
    case 'how-it-works': {
      const [steps, ph] = await Promise.all([listItems<Step>('home.how_steps'), slotPhoto('how.handover')]);
      return { title: 'How it works', h1: HOW.h1, lead: HOW.lead, blocks: [
        { t: 'steps', items: steps.map((x, i) => ({ title: x.title, body: F(x.body), who: x.who, ...(HOW_DETAIL[i] ? { detail: { title: HOW_DETAIL[i]![0], items: HOW_DETAIL[i]![1].map(F) } } : {}) })) },
        { t: 'band', title: HOW.returnH, body: HOW.returnLead, photo: photo(ph), tone: 'dark', facts: rows(HOW.returnFacts, F), note: HOW.extendNote },
        { t: 'facts', title: HOW.afterH, rows: rows(HOW_AFTER, F) },
        { t: 'h', text: HOW.consentsH }, { t: 'p', text: HOW.consentsLead, tone: 'muted' }, { t: 'options', items: HOW_CONSENTS.map(([title, body]) => ({ title, body })) },
        { t: 'links', items: [{ label: 'How we handle your information', to: '/privacy' }] },
        { t: 'cta', title: 'Find the car first.', body: 'The request takes a few minutes and costs nothing.', label: 'Find a car', to: '/cars', tone: 'red' }
      ] };
    }
    case 'faq': {
      const [blocks, owner] = await Promise.all([getBlocks(), faqItems('owners.faq')]);
      const groups = blocks.filter((b) => b.page === 'faq' && b.kind === 'faq').map((b) => ({ title: b.body ?? '', id: String(b.data.id), items: faqOf(b.data.items as FaqItem[], F) }));
      const og = groups.find((g) => g.id === 'owners');
      if (og && !og.items.length) og.items = faqOf(owner.slice(0, 5), F);
      const W = FAQ_SEARCH;
      return { title: 'FAQ', h1: HEADS.faq.h1, lead: HEADS.faq.lead, blocks: [
        { t: 'faqSearch', label: W.label, placeholder: W.placeholder, count: W.count, none: W.none, noneBody: [W.noneP[0], { label: W.noneP[1], to: '/contact' }, W.noneP[2]] },
        { t: 'nav', items: groups.map((g) => ({ label: g.title, id: g.id })) },
        ...groups.flatMap((g): PageBlock[] => [{ t: 'anchor', id: g.id }, { t: 'faq', title: g.title, items: g.items }]),
        { t: 'cta', title: HEADS.faq.ctaH, body: HEADS.faq.ctaP, label: 'Contact us', to: '/contact', tone: 'red' }] };
    }
    case 'contact': {
      const [s, f, ph] = await Promise.all([getSettings(), getFacts(), slotPhoto('contact.city')]);
      const { napAddress } = await import('@/features/seo/business');
      const nap = napAddress(s); const E = f.email_aliases;
      const wa = s.whatsapp ? `https://wa.me/${s.whatsapp.replace(/\D/g, '')}` : null;
      const contact = E.contact ?? s.public_email;
      const road = s.roadside_phone ? tel(s.roadside_phone, s.roadside_phone_display) : null;
      const desks = ([['A booking or a request', E.bookings], ['Listing your car', E.owners], ['A charge or a statement', E.billing], ['Your personal information', E.privacy]] as Array<[string, string | null | undefined]>)
        .filter((r): r is [string, string] => !!r[1]).map(([k, a]): [string, Rich] => [k, mail(a)]);
      const A = HEADS.contact.accident;
      return { title: 'Contact', h1: HEADS.contact.h1, lead: `Questions about a car, a booking or listing your own. ${t.reply}.`, blocks: [
        { t: 'facts', rows: [
          ...(s.phone ? [['Phone', tel(s.phone, s.phone_display)] as [string, Rich]] : []),
          ...(wa ? [['WhatsApp', [{ label: `WhatsApp ${s.whatsapp_display ?? ''}`.trim(), to: wa }]] as [string, Rich]] : []),
          ['Email', contact ? mail(contact) : ''],
          ...(road ? [['On a rental right now', ['Call the 24-hour incident and roadside line, ', ...(road as PageLink[])]] as [string, Rich]] : []),
          ['Hours', `${s.opening_hours_text ?? ''}. ${t.reply}.`],
          ...(nap.street ? [['Location', nap.line] as [string, Rich]] : []),
          ['Where we rent', F('{{serviceArea}}. Delivery anywhere, including {{airports}}')]] },
        ...(desks.length ? [{ t: 'facts', title: 'Write to the right desk', rows: desks } as PageBlock] : []),
        { t: 'alert', tone: 'bad', title: HEADS.contact.accidentH, body: [A[0], ...(road ? [', ', ...(road as PageLink[]), ','] : []), F(A[1])] },
        { t: 'p', tone: 'small', text: [CONTACT_FORM.faq[0], { label: CONTACT_FORM.faq[1], to: '/faq' }, CONTACT_FORM.faq[2]] },
        { t: 'form', form: 'contact', reply: t.reply ?? '' },
        ...(photo(ph) ? [{ t: 'b-photo', photo: photo(ph)! } as PageBlock] : [])
      ] };
    }
    case 'about': {
      const [{ getEntityFacts }, { keyFacts, summary }] = await Promise.all([import('@/features/seo/facts'), import('@/features/seo/llms')]);
      const f = await getEntityFacts();
      const nap: Array<[string, Rich]> = [['Business', f.name], ['Address', f.address], ...(f.phone ? [['Phone', tel(f.phoneE164, f.phone)] as [string, Rich]] : []),
        ...(f.email ? [['Email', mail(f.email)] as [string, Rich]] : []), ...(f.hours ? [['Hours', f.hours] as [string, Rich]] : []),
        ['Area served', f.serviceArea ?? ''], ['Website', siteUrl().replace(/^https?:\/\//, '')]];
      const fleet: Array<[string, string]> = [...f.fleet.classes.map((c): [string, string] => [c.label, `From ${money(c.fromDailyCents)} a day`]),
        ...(f.fleet.fromWeeklyCents ? [['By the week', `From ${money(f.fleet.fromWeeklyCents)}`] as [string, string]] : []), ...(f.fleet.fromMonthlyCents ? [['30 days', `From ${money(f.fleet.fromMonthlyCents)}`] as [string, string]] : []),
        ...(f.chauffeurFromCents ? [['Chauffeur', `From ${money(f.chauffeurFromCents)} an hour${f.chauffeurMinHours ? `, ${f.chauffeurMinHours} hours minimum` : ''}`] as [string, string]] : [])];
      return { title: 'About', h1: `About ${f.name}`, lead: ABOUT.lead(f.tagline), blocks: [
        ...answer(summary(f), keyFacts(f), f.updated, ABOUT.whoH),
        { t: 'facts', title: ABOUT.napH, rows: nap },
        { t: 'h', text: ABOUT.fleetH }, f.fleet.realCars > 0 ? { t: 'facts', rows: fleet } : { t: 'p', text: ABOUT.firstCars },
        { t: 'p', text: [ABOUT.prices(f.policy.hst), { label: ABOUT.pricesLink, to: '/cars' }, '.'], tone: 'small' },
        { t: 'facts', title: ABOUT.rentH, rows: [['Drivers', `${f.drivers.minAge} and up, ${f.drivers.licence}`], ['Booking length', `1 to ${f.policy.maxDays} days`], ['Deposit', `${f.policy.deposits}, shown on each car's page`],
          ['Cancellation', f.policy.cancellation], ['To book', ABOUT.toBook]] },
        { t: 'links', title: ABOUT.doH, items: f.services.map((l) => ({ label: l.name, to: l.path, ...(l.note ? { note: l.note } : {}) })) },
        ...(f.locations.length ? [{ t: 'h', text: ABOUT.placesH, level: 3 } as PageBlock, { t: 'links', items: f.locations.map((l) => ({ label: l.name, to: l.path })) } as PageBlock] : []),
        { t: 'p', text: [ABOUT.llms, { label: 'llms-full.txt', to: '/llms-full.txt' }, '.'], tone: 'small' }
      ] };
    }
    case 'requirements': {
      const [s, f, fleet, reqRows] = await Promise.all([getSettings(), getFacts(), getFleet(), listItems<{ label: string; text: string }>('home.requirements')]);
      const R = REQ_PAGE;
      const phone = s.roadside_phone ? tel(s.roadside_phone, s.roadside_phone_display) as PageLink[] : null;
      const cover = REQ_COVERAGE.map(([o, what, need, check], i): Rich[] => [i === 0 ? [{ label: o, to: '/car-rental/opcf-27' }] : o,
        i === 1 ? [F(what), ' ', { label: R.whichCards, to: '/credit-card-rental-coverage' }] : F(what), need, check]);
      return { title: 'Requirements', h1: R.h1, lead: R.lead, blocks: [
        { t: 'nav', items: R.nav.map(([id, label]) => ({ id, label })) },
        { t: 'anchor', id: 'drivers' }, { t: 'h', text: 'Drivers' }, { t: 'facts', rows: [...reqRows.slice(0, 3).map((r): [string, string] => [r.label, F(r.text)]), ...rows(REQ_DRIVERS, F)] },
        { t: 'table', caption: R.youngCaption, head: [...R.youngHead],
          rows: [[t.youngA ?? '', R.anyCar, t.ydA ?? '', R.noMax], [t.youngB ?? '', R.anyCar, t.ydB ?? '', R.noMax], [`${t.fullAge ?? ''} ${R.andOver}`, R.anyCar, R.none, R.none]] },
        { t: 'p', text: R.youngNote, tone: 'small' },
        { t: 'anchor', id: 'coverage' }, { t: 'h', text: R.coverH }, { t: 'p', text: R.coverLead, tone: 'muted' },
        { t: 'alert', tone: 'ok', title: R.includedH, body: phone ? [R.included[0], R.included[1], ...phone, R.included[2]] : R.included[0] + R.included[2] },
        { t: 'table', head: [...R.coverHead], rows: cover },
        { t: 'p', text: [R.cardLimit[0], { label: R.cardLimit[1], to: '/credit-card-rental-coverage' }, R.cardLimit[2]], tone: 'small' },
        { t: 'p', text: F(R.yourJob), tone: 'muted' },
        { t: 'anchor', id: 'plan' }, { t: 'h', text: PLAN_COVERS.title, level: 3 }, { t: 'p', text: PLAN_COVERS.covered }, { t: 'p', text: PLAN_COVERS.not }, { t: 'p', text: PLAN_COVERS.supplier, tone: 'small' },
        { t: 'anchor', id: 'damage' }, { t: 'h', text: R.damageH },
        { t: 'twofacts', items: R.damage.map(([n, title, body]) => ({ n: F(n), title, body: F(body) })) },
        { t: 'p', text: R.damageNote },
        { t: 'h', text: R.accidentH, level: 3 }, { t: 'list', ordered: true, items: R.accident.map((x) => (typeof x === 'string' ? F(x) : `${x[0]}${s.roadside_phone_display ? `, ${s.roadside_phone_display},` : ''}${F(x[1])}`)) },
        { t: 'anchor', id: 'deposit' }, { t: 'h', text: R.depositH },
        { t: 'table', head: [...R.depositHead], rows: f.deposit_tiers_cents.map((tier) => { const cars = fleet.filter((c) => c.deposit_cents === tier); return [money(tier), cars.length ? carLinks(cars) : R.noneNow]; }) },
        { t: 'facts', rows: rows(REQ_DEPOSIT, F) },
        { t: 'anchor', id: 'fees' }, { t: 'h', text: R.feesH }, { t: 'p', text: R.feesLead, tone: 'muted' },
        { t: 'table', head: [...R.feesHead], rows: REQ_FEES.map(([a, b, c]) => [a, F(b), F(c)]) },
        { t: 'anchor', id: 'rules' }, { t: 'facts', title: R.rulesH, rows: rows(REQ_RULES, F), dark: true },
        ctaBand(R.ctaH, R.ctaP)
      ] };
    }
    case 'delivery': {
      const [s, fleet, f, hero] = await Promise.all([getSettings(), getFleet(), getFacts(), slotPhoto('delivery.hero')]);
      const cutouts = await getCutouts().catch(() => [] as SiteCutout[]);
      const fee = (c: { delivery_fee_cents: number }) => deliveryFrom(c.delivery_fee_cents, f.delivery_min_cents);
      // the same reads as the page: the real cars' lowest fee (never "from $0") and the day one last changed
      const real = fleet.filter((c) => !c.is_sample);
      const delMin = real.length ? Math.min(...real.map(fee)) : 0;
      const delFrom = delMin > 0 ? money(delMin) : null;
      const updated = factsUpdated(real, await contentEpoch());
      const groups = [...new Set(fleet.map(fee))].sort((a, b) => a - b);
      const D = DELIVERY_ANSWER;
      return { title: 'Delivery', h1: DELIVERY.h1, lead: F(DELIVERY.lead), hero: scened('delivery.hero', hero, cutouts, {}), dark: true, blocks: [
        { t: 'cta', label: 'Find a car for delivery', to: '/cars?mode=delivery', tone: 'red' },
        ...answer(F(D.lead(delFrom)), [...(delFrom ? [['Delivery from', D.from(delFrom)] as [string, string]] : []), ['Where', F(D.where)], ['When', D.when], ['How to book', D.how],
          ...(s.phone_display ? [['Phone', s.phone_display] as [string, string]] : [])], updated),
        { t: 'h', text: DELIVERY.howH }, { t: 'p', text: DELIVERY.howLead, tone: 'lead' }, { t: 'steps', items: DELIVERY_STEPS.map(([title, body]) => ({ title, body: F(body) })) },
        { t: 'h', text: DELIVERY.feeH }, { t: 'p', text: DELIVERY.feeLead, tone: 'muted' },
        { t: 'table', head: ['Each way, plus distance', 'Cars'], rows: groups.map((g) => [money(g), carLinks(fleet.filter((c) => fee(c) === g))]) },
        { t: 'facts', rows: rows(DELIVERY_RULES, F) },
        ctaBand(D.ctaH, D.ctaP),
        ...await services('delivery', '/delivery'),
        sticky({ title: D.sticky[0], sub: D.sticky[1], cta: D.sticky[2], href: '/cars' })
      ] };
    }
    case 'list-your-car': {
      const [s, f, faq, hero, calc] = await Promise.all([getSettings(), getFacts(), faqItems('owners.faq'), slotPhoto('owners.hero'),
        // 0354: the earnings calculator's numbers, the same read as the page (the phone does the maths, features/owner/earnings.ts)
        (rpc('owner_calc_data', {}) as unknown as Promise<import('@/features/owner/earnings').CalcData | null>).catch(() => null)]);
      const owners = f.email_aliases.owners ?? s.owners_email ?? null;
      // the page's real cars on its plate (SlotCars): the photo alone is the drawn stand-in with its label
      const cutouts = await getCutouts().catch(() => [] as SiteCutout[]);
      return { title: 'List your car', eyebrow: `Owner program, ${s.city}`, h1: OWNERS.h1, lead: F(OWNERS.lead), hero: scened('owners.hero', hero, cutouts, {}), dark: true, blocks: [
        { t: 'cta', label: 'Apply to list your car', to: '/list-your-car/apply', tone: 'red', second: { label: 'Ask us first', to: '#apply' } },
        { t: 'links', items: [{ label: 'A corporation with a fleet? Lease your cars to us as a fleet supplier', to: '/list-your-car/apply?route=fleet' }] },
        { t: 'facts', rows: rows(OWNER_FACTS, F), dark: true },
        { t: 'anchor', id: 'earnings' }, { t: 'earnings', data: calc },
        { t: 'h', text: OWNERS.howH }, { t: 'p', text: OWNERS.howLead, tone: 'lead' }, { t: 'steps', items: OWNER_STEPS.map(([title, body]) => ({ title, body: F(body) })) },
        { t: 'h', text: OWNERS.modesH }, { t: 'table', head: ['', ...OWNER_MODES.head], rows: OWNER_MODES.rows.map((r) => r.map(F)) },
        { t: 'facts', title: OWNERS.moneyH, rows: rows(OWNER_MONEY, F) },
        { t: 'h', text: OWNERS.costH }, { t: 'p', text: OWNERS.costLead, tone: 'lead' }, { t: 'list', items: [...OWNERS.costTicks] },
        { t: 'cta', label: 'Apply and book the call', to: '#apply' },
        { t: 'anchor', id: 'apply' }, { t: 'h', text: OWNERS.applyH }, { t: 'p', text: F(OWNERS.applyLead), tone: 'lead' },
        { t: 'form', form: 'owner', reply: t.ownerReply ?? '', ...(owners ? { email: owners } : {}) },
        { t: 'faq', title: 'Owner questions', items: faqOf(faq, F) },
        ...await services('owner', '/list-your-car'),
        sticky({ title: OWNERS.sticky[0], sub: OWNERS.sticky[1], cta: OWNERS.sticky[2], href: '/list-your-car/apply' })
      ] };
    }
    case 'deals': {
      const { dealsHubShell } = await import('@/features/promos/deals');
      return shellDoc(await dealsHubShell());
    }
    case 'airport-car-rental': {
      const { airportsHubShell } = await import('@/features/airports/route');
      return shellDoc(await airportsHubShell());
    }
    case 'careers': {
      const [{ openRoles }, { employmentWords }] = await Promise.all([import('@/server/careers'), import('@/features/careers/model')]);
      const roles = await openRoles();
      const C = HEADS.careers;
      return { title: 'Careers', h1: C.h1, lead: C.lead, blocks: [
        { t: 'h', text: 'Open roles' }, { t: 'p', text: C.pick, tone: 'muted' },
        roles.length ? { t: 'articles', items: roles.map((r) => ({ title: r.title, body: r.summary, meta: `${r.location} · ${employmentWords(r.employment_types)} · ${r.pay_text}`, to: `/careers/${r.slug}` })) } : { t: 'p', text: C.none, tone: 'lead' },
        { t: 'p', text: C.how, tone: 'small' },
        ctaBand(C.ctaH, C.ctaP)
      ] };
    }
    case 'guides': {
      const { getArticles } = await import('@/features/seo/data');
      const list = await getArticles();
      return { title: 'Guides', h1: HEADS.guides.h1, lead: HEADS.guides.lead, blocks: [
        { t: 'articles', items: list.map((a) => ({ ...(a.topic ? { kicker: GUIDE_TOPIC[a.topic] ?? a.topic } : {}), title: F(a.title), body: F(a.summary ?? a.description), to: a.path })) },
        ctaBand('Ready to rent?', 'Pick a car and send a request. No payment until we confirm.')] };
    }
    case 'terms': case 'privacy': case 'cancellation-policy': {
      const { legalHtml } = await import('@/features/legal/render');
      let html: string;
      if (page === 'terms') { const [a, c] = await Promise.all([legalHtml('legal.terms'), legalHtml('legal.cancellation')]); html = `${a}<h2 class="d4" id="cancellation">Cancellation and refunds</h2>${c}`; }
      else if (page === 'privacy') html = await legalHtml('legal.privacy');
      else html = await (await import('@/features/legal/cancellation')).cancellationHtml();
      // features/legal/LegalPage.tsx: the day the terms last changed, the sections, and the other legal pages
      const meta = (await block('legal.meta'))?.data as { last_updated?: string } | undefined;
      const heads = [...html.matchAll(/<h2 class="d4" id="([^"]+)">(.*?)<\/h2>/g)].map((m) => ({ id: m[1]!, label: m[2]!.replace(/<[^>]+>/g, '') }));
      return { title: LEGAL[page].h1, h1: LEGAL[page].h1, lead: LEGAL[page].lead, blocks: [
        { t: 'nav', items: heads, plain: LEGAL_SIDE.links.map(([label, to]) => ({ label, to })), ...(meta?.last_updated ? { note: LEGAL_SIDE.updated(meta.last_updated) } : {}) },
        ...htmlBlocks(html)] };
    }
  }
}

/** SeoShell's page (deals, airports) as a document: the head, then its blocks (content-seo-a-parts.ts shellBlocks). */
async function shellDoc(x: import('@/features/seo/Shell').ShellProps): Promise<Omit<PageDoc, 'page'>> {
  return { title: x.h1, h1: x.h1, lead: x.lead.filter(Boolean).join('\n\n'), dark: true,
    blocks: [{ t: 'crumbs', items: x.trail.map(([label, to]) => ({ label, ...(to ? { to } : {}) })) }, ...await shellBlocks(x)] };
}

export async function contentPage(page: PageId): Promise<PageDoc | null> {
  const t = await getTokens();
  const doc = await build(page, t, (x: string) => fill(x, t));
  if (!doc) return null;
  // the page's breadcrumbs, as its PageHead shows them (deals and airports bring their own from the shell)
  const crumbs: PageBlock[] = page === 'home' || doc.blocks[0]?.t === 'crumbs' ? [] : [{ t: 'crumbs', items: [{ label: CRUMB.home, to: '/' }, { label: (CRUMB as Record<string, string>)[page] ?? doc.h1 }] }];
  return { page, ...doc, blocks: [...crumbs, ...doc.blocks] };
}

/** One deal (/deals/<slug>): the website's deal page (features/promos/deals.tsx dealShell). */
export async function dealPage(slug: string): Promise<PageDoc | null> {
  const x = await (await import('@/features/promos/deals')).dealShell(slug);
  return x && { page: x.path.slice(1), ...await shellDoc(x) };
}
