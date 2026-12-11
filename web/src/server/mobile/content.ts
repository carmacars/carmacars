import 'server-only';
import type { PageBlock, PageDoc, PageId, Photo } from '@/features/mobile-api/contract';
import { faqItems, fill, getBlocks, getFacts, getFleet, getSettings, getTokens, listItems, photoUrl, slotPhoto, type Tokens } from '@/lib/site';
import type { FaqItem, SlotPhoto } from '@/lib/types';
import { rpc } from '@/lib/db/repo';
import { money } from '@/lib/format';
import { MONTHS } from '@/lib/dates';
import { deliveryFrom } from '@/lib/site';
import {
  DELIVERY, DELIVERY_RULES, DELIVERY_STEPS, GUIDE_TOPIC, HEADS, HOME, HOME_FACTS, HOW, HOW_AFTER, HOW_CONSENTS, HOW_DETAIL, LEGAL, OWNERS, OWNER_FACTS, OWNER_MODES,
  OWNER_MONEY, OWNER_STEPS, REQ_COVERAGE, REQ_DEPOSIT, REQ_DRIVERS, REQ_FEES, REQ_RULES, type Rows
} from '@/features/site-pages/copy';
import { htmlBlocks } from '@/features/legal/blocks';

// The public pages as blocks for the app (REQ-844): the same data and the same words the website's pages read
// (src/app/<page>/page.tsx, src/features/site-pages/copy.ts), drawn natively by apps/carmacars-native/src/ui/page.tsx.

type Step = { title: string; body: string; who: string };
type Opt = { title: string; body: string };
const photo = (p: SlotPhoto | null): Photo | null => (p ? { url: photoUrl(p.tall?.path ?? p.wide.path), alt: p.alt, width: p.tall?.width ?? p.wide.width, height: p.tall?.height ?? p.wide.height } : null);
const rows = (r: Rows, F: (x: string) => string): Array<[string, string]> => r.map(([k, v]) => [F(k), F(v)]);
const faqOf = (items: FaqItem[], F: (x: string) => string) => items.map((q) => ({ question: F(q.question), answer: F(q.answer) }));

async function reviews(): Promise<PageBlock> {
  type R = { rating: number; title: string | null; body: string | null; reviewer_first_name: string | null; vehicle_label: string | null; review_month: string | null; staff_reply: string | null };
  const list = ((await rpc('public_reviews', { p_limit: 6, p_offset: 0 }).catch(() => [])) ?? []) as unknown as R[];
  const month = (iso: string | null) => (iso ? `${MONTHS[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}` : '');
  return { t: 'reviews', empty: 'No reviews from our renters yet. After each rental we ask the renter how it went. Reviews appear here once our team has checked them.',
    items: list.map((r) => ({ rating: r.rating, title: r.title, body: r.body, by: r.reviewer_first_name, meta: [r.vehicle_label, month(r.review_month)].filter(Boolean).join(', '), reply: r.staff_reply })) };
}

async function build(page: PageId, t: Tokens, F: (x: string) => string): Promise<PageDoc | null> {
  switch (page) {
    case 'home': {
      const [s, f, faq, steps, reqs, cover, hero, deliv, owner] = await Promise.all([getSettings(), getFacts(), faqItems('home.faq'), listItems<Step>('home.how_steps'),
        listItems<{ label: string; text: string }>('home.requirements'), listItems<Opt>('home.coverage_options'), slotPhoto('home.hero'), slotPhoto('home.delivery'), slotPhoto('home.owner')]);
      const airports = f.airports.map((a) => a.name.replace(/ (International|Toronto City) Airport$/, '')).join(' and ');
      return { page, title: s.brand_name, eyebrow: `Car rental in ${s.city}`, h1: s.tagline ?? s.brand_name, lead: F(HOME.lead), hero: photo(hero), dark: true, blocks: [
        { t: 'search' },
        { t: 'facts', rows: rows(HOME_FACTS, F), dark: true },
        { t: 'cars', title: HOME.fleetH, lead: F(HOME.fleetLead), limit: 7 },
        { t: 'h', text: HOME.howH }, { t: 'p', text: HOME.howLead, tone: 'lead' },
        { t: 'steps', items: steps.map((x) => ({ title: x.title, body: F(x.body), who: x.who })) },
        { t: 'links', items: [{ label: 'The full walkthrough', to: '/how-it-works' }] },
        { t: 'band', title: HOME.deliveryH, body: HOME.deliveryLead, photo: photo(deliv), tone: 'dark', facts: [['Each way', F('From {{delMin}}')], ['Airports', airports]], note: HOME.deliveryNote, link: { label: 'How delivery works', to: '/delivery' } },
        { t: 'h', text: HOME.reqH }, { t: 'facts', rows: reqs.map((r) => [r.label, F(r.text)]) }, { t: 'links', items: [{ label: 'Requirements in full', to: '/requirements' }] },
        { t: 'h', text: HOME.coverH }, { t: 'p', text: HOME.coverLead }, { t: 'options', items: cover.map((o) => ({ title: o.title, body: F(o.body) })) }, { t: 'p', text: F(HOME.coverNote), tone: 'small' },
        { t: 'band', title: HOME.ownerH, body: F(HOME.ownerLead), photo: photo(owner), tone: 'red', link: { label: 'List your car', to: '/list-your-car' } },
        { t: 'h', text: HOME.reviewsH }, await reviews(),
        { t: 'faq', title: HOME.faqH, items: faqOf(faq, F) }, { t: 'links', items: [{ label: 'All questions', to: '/faq' }] },
        { t: 'cta', title: t.carma, body: HOME.cta, label: 'Find a car', to: '/cars', tone: 'red' }
      ] };
    }
    case 'how-it-works': {
      const [steps, ph] = await Promise.all([listItems<Step>('home.how_steps'), slotPhoto('how.handover')]);
      return { page, title: 'How it works', h1: HOW.h1, lead: HOW.lead, blocks: [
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
      return { page, title: 'FAQ', h1: HEADS.faq.h1, lead: HEADS.faq.lead, blocks: [...groups.map((g): PageBlock => ({ t: 'faq', title: g.title, items: g.items })),
        { t: 'cta', title: HEADS.faq.ctaH, body: HEADS.faq.ctaP, label: 'Contact us', to: '/contact', tone: 'dark' }] };
    }
    case 'contact': {
      const [s, f, ph] = await Promise.all([getSettings(), getFacts(), slotPhoto('contact.city')]);
      const { napAddress } = await import('@/features/seo/business');
      const nap = napAddress(s); const E = f.email_aliases;
      const items: Extract<PageBlock, { t: 'contact' }>['items'] = [];
      if (s.phone) items.push({ kind: 'call', label: 'Phone', value: s.phone_display ?? s.phone, href: `tel:${s.phone}` });
      if (s.whatsapp) items.push({ kind: 'whatsapp', label: 'WhatsApp', value: `WhatsApp ${s.whatsapp_display ?? ''}`.trim(), href: `https://wa.me/${s.whatsapp.replace(/\D/g, '')}` });
      const mail = E.contact ?? s.public_email; if (mail) items.push({ kind: 'email', label: 'Email', value: mail, href: `mailto:${mail}` });
      if (s.roadside_phone) items.push({ kind: 'roadside', label: 'On a rental right now', value: `24-hour incident and roadside line, ${s.roadside_phone_display ?? s.roadside_phone}`, href: `tel:${s.roadside_phone}` });
      const desks: Array<[string, string]> = ([['A booking or a request', E.bookings], ['Listing your car', E.owners], ['A charge or a statement', E.billing], ['Your personal information', E.privacy]] as Array<[string, string | null | undefined]>)
        .filter((r): r is [string, string] => !!r[1]);
      return { page, title: 'Contact', h1: HEADS.contact.h1, lead: `Questions about a car, a booking or listing your own. ${t.reply ?? ''}.`.replace(/ \.$/, '.'), hero: photo(ph), blocks: [
        { t: 'contact', items },
        { t: 'facts', rows: [['Hours', `${s.opening_hours_text ?? ''}. ${t.reply ?? ''}.`], ...(nap.street ? [['Location', nap.line] as [string, string]] : []), ['Where we rent', F('{{serviceArea}}. Delivery anywhere, including {{airports}}')]] },
        ...(desks.length ? [{ t: 'facts', title: 'Write to the right desk', rows: desks } as PageBlock] : []),
        { t: 'alert', tone: 'bad', title: 'After an accident', body: F(HEADS.contact.accident) },
        { t: 'form', form: 'contact' },
        { t: 'links', items: [{ label: 'Most questions are answered in the FAQ', to: '/faq' }] }
      ] };
    }
    case 'about': {
      const [{ getEntityFacts }, { keyFacts, summary }] = await Promise.all([import('@/features/seo/facts'), import('@/features/seo/llms')]);
      const f = await getEntityFacts();
      const nap: Array<[string, string]> = [['Business', f.name], ['Address', f.address], ...(f.phone ? [['Phone', f.phone] as [string, string]] : []), ...(f.email ? [['Email', f.email] as [string, string]] : []), ...(f.hours ? [['Hours', f.hours] as [string, string]] : [])];
      const fleet: Array<[string, string]> = f.fleet.realCars > 0 ? [['Cars listed', String(f.fleet.realCars)], ...f.fleet.classes.map((c): [string, string] => [c.label, `${c.count} ${c.count === 1 ? 'car' : 'cars'}, from ${money(c.fromDailyCents)} a day`]),
        ...(f.fleet.fromWeeklyCents ? [['By the week', `From ${money(f.fleet.fromWeeklyCents)}`] as [string, string]] : []), ...(f.fleet.fromMonthlyCents ? [['30 days', `From ${money(f.fleet.fromMonthlyCents)}`] as [string, string]] : []),
        ...(f.chauffeurFromCents ? [['Chauffeur', `From ${money(f.chauffeurFromCents)} an hour${f.chauffeurMinHours ? `, ${f.chauffeurMinHours} hours minimum` : ''}`] as [string, string]] : [])] : [];
      return { page, title: 'About', h1: `About ${f.name}`, lead: f.tagline ? `${f.tagline} The facts, in one place.` : 'The facts, in one place.', updated: f.updated, blocks: [
        { t: 'h', text: 'Who we are' }, { t: 'p', text: summary(f), tone: 'lead' }, { t: 'facts', rows: keyFacts(f) },
        { t: 'facts', title: 'Name, address and phone', rows: nap },
        { t: 'h', text: 'Fleet and prices' }, fleet.length ? { t: 'facts', rows: fleet } : { t: 'p', text: 'Our first cars are being listed. Each car shows its own rates and deposit on its page.' },
        { t: 'p', text: `Prices in Canadian dollars, before HST (${f.policy.hst}).`, tone: 'small' },
        { t: 'facts', title: 'Renting', rows: [['Drivers', `${f.drivers.minAge} and up, ${f.drivers.licence}`], ['Booking length', `1 to ${f.policy.maxDays} days`], ['Deposit', `${f.policy.deposits}, shown on each car's page`],
          ['Cancellation', f.policy.cancellation], ['To book', 'Choose a car and send a request, with no payment. You pay once we confirm the car and the price.']] },
        { t: 'links', title: 'What we do', items: f.services.map((l) => ({ label: l.name, to: l.path, ...(l.note ? { note: l.note } : {}) })) },
        ...(f.locations.length ? [{ t: 'links', title: 'Places we deliver to', chips: true, items: f.locations.map((l) => ({ label: l.name, to: l.path })) } as PageBlock] : [])
      ] };
    }
    case 'requirements': {
      const [s, f, fleet, reqRows] = await Promise.all([getSettings(), getFacts(), getFleet(), listItems<{ label: string; text: string }>('home.requirements')]);
      return { page, title: 'Requirements', h1: 'What you need, and how you’re covered.', lead: 'The rules are short. Here they are in full, with the numbers.', blocks: [
        { t: 'h', text: 'Drivers' }, { t: 'facts', rows: [...reqRows.slice(0, 3).map((r): [string, string] => [r.label, F(r.text)]), ...rows(REQ_DRIVERS, F)] },
        { t: 'table', caption: 'Young driver fees, by age at pickup', head: ['Age', 'Which cars', 'Usual fee per day', 'Most per rental'],
          rows: [[t.youngA ?? '', 'Any car', t.ydA ?? '', 'No maximum'], [t.youngB ?? '', 'Any car', t.ydB ?? '', 'No maximum'], [`${t.fullAge ?? ''} and over`, 'Any car', 'None', 'None']] },
        { t: 'h', text: 'Coverage' }, { t: 'p', text: 'Liability is included. Damage to the car is on you, so you need one of three options in place before we release it.', tone: 'muted' },
        { t: 'alert', tone: 'ok', title: 'Included in every rate', body: `Third-party liability coverage at the minimum limits Ontario law requires, and basic 24-hour roadside assistance for mechanical breakdown${s.roadside_phone_display ? `: call ${s.roadside_phone_display}` : ''}. Liability coverage does not cover damage to the rental car or your belongings.` },
        { t: 'options', items: REQ_COVERAGE.map(([o, what, need, check]) => ({ title: o, body: `${F(what)} We need: ${need}. We check: ${check}.` })) },
        { t: 'links', items: [{ label: 'Which credit cards include coverage', to: '/credit-card-rental-coverage' }] },
        { t: 'h', text: 'Deposit' }, { t: 'table', head: ['Deposit', 'Cars with this deposit'], rows: f.deposit_tiers_cents.map((tier) => [money(tier), fleet.filter((c) => c.deposit_cents === tier).map((c) => `${c.make} ${c.model}`).join(', ') || 'None right now']) },
        { t: 'facts', rows: rows(REQ_DEPOSIT, F) },
        { t: 'h', text: 'Fees you might meet' }, { t: 'p', text: 'Standard amounts, before HST. The amounts in your own rental agreement are the ones that apply.', tone: 'muted' },
        { t: 'table', head: ['Fee', 'When', 'Amount'], rows: REQ_FEES.map(([a, b, c]) => [a, F(b), F(c)]) },
        { t: 'facts', title: 'Rules of the road', rows: rows(REQ_RULES, F), dark: true },
        { t: 'cta', title: 'Ready when you are.', body: 'Pick a car and send a request. We take it from there.', label: 'Find a car', to: '/cars', tone: 'red' }
      ] };
    }
    case 'delivery': {
      const [fleet, f, hero] = await Promise.all([getFleet(), getFacts(), slotPhoto('delivery.hero')]);
      const fee = (c: { delivery_fee_cents: number }) => deliveryFrom(c.delivery_fee_cents, f.delivery_min_cents);
      const groups = [...new Set(fleet.map(fee))].sort((a, b) => a - b);
      return { page, title: 'Delivery', h1: DELIVERY.h1, lead: F(DELIVERY.lead), hero: photo(hero), dark: true, blocks: [
        { t: 'cta', label: 'Find a car for delivery', to: '/cars?mode=delivery', tone: 'red' },
        { t: 'h', text: DELIVERY.howH }, { t: 'p', text: DELIVERY.howLead, tone: 'lead' }, { t: 'steps', items: DELIVERY_STEPS.map(([title, body]) => ({ title, body: F(body) })) },
        { t: 'h', text: DELIVERY.feeH }, { t: 'p', text: DELIVERY.feeLead, tone: 'muted' },
        { t: 'table', head: ['Each way, plus distance', 'Cars'], rows: groups.map((g) => [money(g), fleet.filter((c) => fee(c) === g).map((c) => `${c.make} ${c.model}`).join(', ')]) },
        { t: 'facts', rows: rows(DELIVERY_RULES, F) },
        { t: 'cta', title: 'Delivery is one tick in the request.', body: 'Pick the car first. The delivery fee is on its page.', label: 'Find a car', to: '/cars', tone: 'red' }
      ] };
    }
    case 'list-your-car': {
      const [s, faq, hero] = await Promise.all([getSettings(), faqItems('owners.faq'), slotPhoto('owners.hero')]);
      return { page, title: 'List your car', eyebrow: `Owner program, ${s.city}`, h1: OWNERS.h1, lead: F(OWNERS.lead), hero: photo(hero), dark: true, blocks: [
        { t: 'cta', label: 'Apply to list your car', to: '/list-your-car/apply', tone: 'red' },
        { t: 'links', items: [{ label: 'A corporation with a fleet? Lease your cars to us as a fleet supplier', to: '/list-your-car/apply?route=fleet' }] },
        { t: 'facts', rows: rows(OWNER_FACTS, F), dark: true },
        { t: 'h', text: OWNERS.howH }, { t: 'p', text: OWNERS.howLead, tone: 'lead' }, { t: 'steps', items: OWNER_STEPS.map(([title, body]) => ({ title, body: F(body) })) },
        { t: 'h', text: OWNERS.modesH }, { t: 'table', head: ['', ...OWNER_MODES.head], rows: OWNER_MODES.rows.map((r) => r.map(F)) },
        { t: 'facts', title: OWNERS.moneyH, rows: rows(OWNER_MONEY, F) },
        { t: 'h', text: OWNERS.costH }, { t: 'p', text: OWNERS.costLead }, { t: 'list', items: [...OWNERS.costTicks] },
        { t: 'cta', title: OWNERS.applyH, body: F(OWNERS.applyLead), label: 'Apply and book the call', to: '/list-your-car/apply', tone: 'dark' },
        { t: 'faq', title: 'Owner questions', items: faqOf(faq, F) }
      ] };
    }
    case 'deals': {
      const [{ getDeals }, s] = await Promise.all([import('@/features/promos/deals'), getSettings()]);
      const all = await getDeals();
      return { page, title: 'Deals', h1: 'Car rental deals in Toronto',
        lead: all.length ? `${s.brand_name} promos for the holidays, sales and GTA events coming up. Each has a code for the request form.` : `No promo is running right now. ${s.brand_name} runs one for every holiday, sale and major GTA event: check back, or see the cars and their prices now.`,
        blocks: [{ t: 'links', title: 'Deals', items: all.map((y) => ({ label: `${y.name}: ${y.offer}${y.code ? `, code ${y.code}` : ''}`, to: `/deals/${y.slug}` })) }, { t: 'cars', title: 'Cars ready to book' }] };
    }
    case 'airport-car-rental': {
      const [{ getAirports }, s] = await Promise.all([import('@/features/airports/data'), getSettings()]);
      const all = await getAirports();
      return { page, title: 'Airports', h1: 'Airport car rental, delivered to the terminal', lead: `${s.brand_name} meets you at the terminal with the car, at the standard delivery price.`,
        blocks: [{ t: 'links', title: 'Airports', items: all.map((x) => ({ label: `${x.name} (${x.code})${x.delivery_from_cents ? `, delivery from ${money(x.delivery_from_cents)}` : ''}`, to: `/airport-car-rental/${x.code.toLowerCase()}` })) }, { t: 'cars' }] };
    }
    case 'careers': {
      const [{ openRoles }, { employmentWords }] = await Promise.all([import('@/server/careers'), import('@/features/careers/model')]);
      const roles = await openRoles();
      return { page, title: 'Careers', h1: HEADS.careers.h1, lead: HEADS.careers.lead, blocks: [
        { t: 'h', text: 'Open roles' },
        roles.length ? { t: 'links', items: roles.map((r) => ({ label: r.title, to: `/careers/${r.slug}`, note: `${r.summary} ${r.location} · ${employmentWords(r.employment_types)} · ${r.pay_text}` })) } : { t: 'p', text: HEADS.careers.none, tone: 'lead' },
        { t: 'p', text: HEADS.careers.how, tone: 'small' }
      ] };
    }
    case 'guides': {
      const { getArticles } = await import('@/features/seo/data');
      const list = await getArticles();
      return { page, title: 'Guides', h1: HEADS.guides.h1, lead: HEADS.guides.lead, blocks: [{ t: 'links', items: list.map((a) => ({ label: F(a.title), to: a.path, note: [a.topic ? GUIDE_TOPIC[a.topic] ?? a.topic : null, F(a.summary ?? a.description)].filter(Boolean).join(': ') })) },
        { t: 'cta', title: 'Ready to rent?', body: 'Pick a car and send a request. No payment until we confirm.', label: 'Find a car', to: '/cars', tone: 'red' }] };
    }
    case 'terms': case 'privacy': case 'cancellation-policy': {
      const { legalHtml } = await import('@/features/legal/render');
      let html: string;
      if (page === 'terms') { const [a, c] = await Promise.all([legalHtml('legal.terms'), legalHtml('legal.cancellation')]); html = `${a}<h2>Cancellation and refunds</h2>${c}`; }
      else if (page === 'privacy') html = await legalHtml('legal.privacy');
      else html = await (await import('@/features/legal/cancellation')).cancellationHtml();
      return { page, title: LEGAL[page].h1, h1: LEGAL[page].h1, lead: LEGAL[page].lead, blocks: htmlBlocks(html) };
    }
  }
}

export async function contentPage(page: PageId): Promise<PageDoc | null> {
  const t = await getTokens();
  return build(page, t, (x: string) => fill(x, t));
}

/** One deal (/deals/<slug>): the same words as the site's deal page (features/promos/deal-copy.ts). */
export async function dealPage(slug: string): Promise<PageDoc | null> {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return null;
  const x = (await rpc('promo_deal', { p_slug: slug }).catch(() => null)) as unknown as import('@/features/promos/deal-copy').Deal | null;
  if (!x) return null;
  const [{ dealCopy, dealDay }, s] = await Promise.all([import('@/features/promos/deal-copy'), getSettings()]);
  const c = dealCopy(x, s.brand_name);
  return { page: `deals/${x.slug}`, title: x.name, h1: c.h1, lead: c.lead.join(' '), blocks: [
    { t: 'facts', rows: [['Offer', x.offer], ['Code', x.code ?? 'Opens soon'], ['Ends', dealDay(x.ends_on)], ...(x.event ? [['Venue', x.event.venue] as [string, string]] : [])] },
    { t: 'cars', title: 'Cars ready to book' }, { t: 'faq', items: c.faq }
  ] };
}
