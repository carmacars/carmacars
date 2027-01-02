import 'server-only';
import type { BOOK_ROUTES, CardCar, DayInfo } from '@/features/mobile-api/routes-book';
import type { Handler } from './routes';
import { fail, ok } from './reply';
import { rpc } from '@/lib/db/repo';
import type { TypePrice } from '@/features/booking/category';
import { addDays, clock, shortDate, torontoInstant, torontoMinutesNow, torontoToday } from '@/lib/dates';
import { money, FUEL_LABEL } from '@/lib/format';
import { rentalDays } from '@/lib/rental-days';
import { fill, getClasses, getFacts, getFleet, getSettings, getTokens, listItems, photoUrl } from '@/lib/site';
import type { CarPage, CarRow, Photo } from '@/lib/types';
import { colourGroup } from '@/features/fleet/car-search';
import { carIdentity, carMake, carShown } from '@/features/vin/car-identity';
import { slidePhotos } from '@/lib/card-photos-model';
import { carFitOf } from '@/lib/car-fit';
import { GATE_OFF } from '@/features/phone-gate/rules';
import { blocksFromCalendar, dayState, partText, timeProblem, type Block } from '@/features/calendar/availability';
import { ESTIMATE_WORDS, describe, rateRows, type Quote } from '@/features/booking/estimate-words';
import { upsell, upsellText } from '@/features/booking/upsell';
import * as CC from '@/features/car/car-copy';
import { CARD_ACK, OPCF_ACK } from '@/features/protection/model';
import { carDepth } from '@/features/seo/car-depth';
import { depth as depthBlocks, promo } from './seo-b/kit';

// REQ-844 slice 1: handlers for the cars list, the car page and the request flow (routes in
// src/features/mobile-api/routes-book.ts). Each is a thin call to what the website already runs for the same page: the
// same reads (getFleet, car_page, quote_booking, addons_for_car, public_vehicle_calendar), the same server actions
// (saveRequestDraft, loadRequestDraft, coverageCards, coverageCardCheck) and the same words (car-copy, estimate-words).

const SLUG = /^[a-z0-9-]{1,120}$/;
/** the request form's hint under Text or Both for a renter with no verified phone (RequestWizard.tsx) */
export const TEXT_LATER = 'Texts go to a mobile number you verify: sign in with your phone number after you send this. Until then we email you.';
type Cal = { unavailable_from: string; unavailable_to: string };
const colourOf = (c: { colour: string | null }) => colourGroup(c.colour);

/** Where a photo puts its car in the frame (lib/car-fit.ts), as the website's CarImage: null when the photo stands as it is. */
const fitOf = (p: Parameters<typeof carFitOf>[0]) => { const f = carFitOf(p); return f && (f.s !== 1 || f.mirror || f.tx || f.ty) ? { s: f.s, mirror: f.mirror, tx: f.tx, ty: f.ty } : null; };

/** A car as the website's CarCard draws it (components/CarCard.tsx), with the filters' names. */
function card(c: CarRow, labels: Record<string, string>, photosMax: number = GATE_OFF.free_photos): CardCar {
  const real = !!c.cover && !c.cover.sample && !c.cover.placeholder;
  return {
    vehicle_id: c.vehicle_id, slug: c.slug, year: c.year, make: c.make, model: c.model, trim: c.trim, colour: c.colour, fuel: c.fuel, fuel_label: FUEL_LABEL[c.fuel] ?? c.fuel,
    classes: c.classes, class_text: CC.classText(c.classes, labels), body_style: c.body_style, seats: c.seats, transmission: c.transmission, daily_rate_cents: c.daily_rate_cents,
    instant_book: c.instant_book === true, is_sample: !!c.is_sample, allows_18_to_20: !!c.allows_18_to_20, is_featured: !!c.is_featured, hot: !!c.hot, pinned: !!c.pinned, edited: !!c.cover?.generated, popular: !!c.popular, insurance_included: !!c.insurance_included, no_credit_card: !!c.no_credit_card,
    car_code: c.car_code ?? null, make_name: carMake(c.make), deposit_cents: c.deposit_cents, family: c.model_family || carIdentity(c.make, c.model, c.trim ?? null).model, colour_name: colourOf(c),
    cover: c.cover ? { url: photoUrl(c.cover.path), alt: c.cover.alt ?? '', sample: !!c.cover.sample, placeholder: !!c.cover.placeholder, fit: real ? fitOf(c.cover) : null,
      facing: c.cover.cutout?.facing ?? (real ? (/right/.test(c.cover.shot ?? '') ? 'right' : 'left') : null),
      matte: real && c.cover.cutout?.kind === 'matte' && c.cover.cutout.plate ? { url: photoUrl(c.cover.cutout.path), plate: photoUrl(c.cover.cutout.plate) } : null } : null,
    photos: real ? Math.max(1, Math.min(photosMax, 5, c.rendered ?? 1)) : 1,
    // the card's studio turn (CarCard.tsx): only over a sample cover that is not the "Photos coming soon" one
    studio: c.cover?.sample && !c.cover.placeholder ? (c.studio ?? []).map((p) => ({ url: photoUrl(p.path), plate: p.plate ? photoUrl(p.plate) : null, fit: fitOf(p) })) : []
  };
}
const labelsOf = async () => Object.fromEntries((await getClasses()).map((k) => [k.code, k.label]));

/** The car's free and taken days for the next six months, as the website's calendar marks them. */
async function daysOf(vehicleId: string): Promise<{ blocks: Block[]; days: Record<string, DayInfo> }> {
  const today = torontoToday();
  const rows = ((await rpc('public_vehicle_calendar', { p_vehicle: vehicleId, p_from: today, p_to: addDays(today, 183) }).catch(() => [])) ?? []) as Cal[];
  const blocks = blocksFromCalendar(rows);
  const days: Record<string, DayInfo> = {};
  for (let d = today, i = 0; i < 184; i++, d = addDays(d, 1)) {
    const st = dayState(d, blocks);
    if (st) days[d] = st.full ? { full: true } : { ...st, text: partText(st) };
  }
  return { blocks, days };
}

export const BOOK_HANDLERS: { [I in keyof typeof BOOK_ROUTES]: Handler<I> } = {
  'book.fleet': async () => {
    const [s, f, t, fleet, classes, makes, fleetMakes] = await Promise.all([getSettings(), getFacts(), getTokens(), getFleet(), getClasses(),
      rpc('vehicle_makes', {}).catch(() => null) as Promise<unknown>, rpc('vehicle_fleet_makes', {}).catch(() => null) as Promise<unknown>]);
    const labels = Object.fromEntries(classes.map((k) => [k.code, k.label]));
    const used = classes.map((c) => c.code).filter((code) => fleet.some((car) => car.classes.includes(code)));
    const prices = fleet.map((c) => c.daily_rate_cents / 100);
    const all = [...((makes ?? []) as Array<{ name: string; path: string }>), ...((fleetMakes ?? []) as Array<{ name: string; path: string }>)].sort((a, b) => a.name.localeCompare(b.name));
    return ok({ cars: fleet.map((c) => card(c, labels)), classes, used, maxDays: f.max_rental_days, minP: Math.floor(Math.min(...prices) / 10) * 10, maxP: Math.ceil(Math.max(...prices) / 10) * 10,
      city: s.city, makes: all.map((m) => ({ name: m.name, path: m.path })), carma: t.carma ?? '' });
  },
  'book.photos': async ({ params }) => {
    if (!SLUG.test(params.slug ?? '')) return fail('not_found', 'Car not found.', 404);
    const car = (await getFleet()).find((c) => c.slug === params.slug);
    const rows = (await rpc('vehicle_photos_public', { p_slug: params.slug! }).catch(() => null)) as unknown;
    const list = (Array.isArray(rows) ? rows : []) as Photo[];
    return ok(slidePhotos(list, car?.cover?.path ?? null, 5).map((p) => ({ url: photoUrl(p.path), alt: p.alt ?? '', fit: fitOf(p) })));
  },
  'book.car': async ({ params }) => {
    if (!SLUG.test(params.slug ?? '')) return fail('not_found', 'Car not found.', 404);
    const page = (await rpc('car_page', { p_slug: params.slug! })) as unknown as (CarPage & { redirect?: string }) | null;
    if (!page?.vehicle_id || page.redirect) return fail('not_found', 'This car is no longer listed.', 404);
    const c = carShown(page);
    const [{ carFaq, perDayFees }, { pickSimilar }, { getReviews }, { getHubLinks, getSeoLinks }] = await Promise.all([import('@/features/car/faq'), import('@/features/seo/steer'),
      import('@/features/seo/SiteReviews'), import('@/features/seo/data')]);
    const [s, f, t, fleet, labels, cover, places, terms, cal, sum, hubs, links, addons] = await Promise.all([getSettings(), getFacts(), getTokens(), getFleet(), labelsOf(),
      listItems<{ title: string; body: string }>('home.coverage_options'), rpc('handover_places', { p_vehicle: c.vehicle_id }).catch(() => null) as Promise<unknown>,
      perDayFees(c.vehicle_id), daysOf(c.vehicle_id), getReviews(c.is_sample ? null : c.vehicle_id), getHubLinks(), getSeoLinks(),
      rpc('addons_for_car', { p_vehicle: c.vehicle_id, p_pickup: null, p_return: null } as never).catch(() => []) as Promise<unknown>]);
    const F = (x: string) => fill(x, t);
    const row = fleet.find((x) => x.slug === c.slug);
    const classText = CC.classText(c.classes, labels);
    const ev = c.fuel === 'electric';
    const ydA = terms.young_driver_18_20 ?? null; const ydB = terms.young_driver_21_25 ?? null; const addPerDay = terms.additional_driver ?? null;
    const common = carFaq(c, { ydA, ydB, ev }, t);
    const key = (q: string) => q.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const faq0 = [...common, ...c.faq.filter((q) => !common.some((x) => key(x.question) === key(q.question)))];
    // the same similar cars as the website's page (2000: the closest, the popular ones last, rotated by the page)
    const similar = pickSimilar(fleet.filter((x) => x.slug !== c.slug).map((x) => ({ x, d: (x.class === c.class ? 0 : 6000) + Math.abs(x.daily_rate_cents - c.daily_rate_cents) }))
      .sort((a, b) => a.d - b.d).map((o) => o.x), c.popular ? 6 : 3, c.slug);
    const own = sum && sum.scope === 'car' ? sum : null;
    const month = (m: string) => new Intl.DateTimeFormat('en-CA', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(m));
    const has = (k: string) => c.classes.includes(k);
    const want = new Set(['toronto', 'car-delivery', 'monthly', 'weekly', ...(has('suv') ? ['suv'] : []), ...(has('luxury') || has('premium') || has('exotic') ? ['luxury'] : []),
      ...((c.seats ?? 0) >= 7 ? ['minivan'] : []), ...(['electric', 'hybrid', 'plug_in_hybrid'].includes(c.fuel) ? ['electric'] : []), ...(has('economy') || has('standard') ? ['economy'] : []),
      ...(c.allows_18_to_20 ? ['young-drivers'] : [])]);
    const landing = links.filter((l) => want.has(l.slug));
    // the figures board under the reviews and its questions, as the website's page (seo/car-depth.ts), and the other services
    const [depth, promoBlocks] = await Promise.all([carDepth(c, similar, landing), c.is_sample ? Promise.resolve([]) : promo('rental', c.canonical_path)]);
    const faq = [...faq0, ...depth.faq.filter((q) => !faq0.some((x) => key(x.question) === key(q.question)))];
    const pl = (places ?? null) as { owner_location?: boolean } | null;
    const cov = CC.coverage(c, F, cover);
    const base = row ? card(row, labels) : card(c, labels);
    return ok({
      car: { ...base, canonical_path: c.canonical_path, taking_requests: c.taking_requests, allows_18_to_20: c.allows_18_to_20, weekend_rate_cents: c.weekend_rate_cents, weekly_rate_cents: c.weekly_rate_cents,
        monthly_rate_cents: c.monthly_rate_cents, multi_day_rate_cents: c.multi_day_rate_cents ?? null, delivery_fee_cents: c.delivery_fee_cents, pickup_fee_cents: c.pickup_fee_cents,
        deposit_cents: c.deposit_cents, km_allowance_per_day: c.km_allowance_per_day, model_hub_path: c.model_hub_path },
      photos: c.photos.map((p) => ({ url: photoUrl(p.path), alt: p.alt ?? '', label: p.label ?? '', generated: !!p.generated, real: !!p.real })),
      words: {
        name: CC.name(c), heading: CC.heading(c), lead: CC.lead(c, s.city),
        perks: [...(c.insurance_included ? [CC.PERKS.insurance] : []), ...(c.no_credit_card ? [CC.PERKS.noCard] : [])],
        description: (c.description ?? '').split(/\n{2,}/).filter(Boolean), keySpecs: CC.keySpecs(c), from: money(CC.fromDay(c)),
        guideline: c.guideline_rates ? CC.GUIDELINE_NOTE : null, code: c.car_code ? CC.carCodeNote(c.car_code) : null,
        clarity: c.guideline_rates ? [] : CC.priceClarity(c, { monthDays: t.monthDays!, hst: t.hst! }), trust: c.taking_requests ? CC.TRUST.map(([, x]) => x) : [],
        popular: c.popular && !c.is_sample ? CC.POPULAR : null, note: c.is_sample ? CC.EXAMPLE_NOTE : CC.requestNote(c), example: !!c.is_sample, cta: CC.CTA,
        nav: CC.NAV.filter(([id]) => id !== 'dates' || c.taking_requests),
        rates: CC.rates(c, F), specs: { ...CC.specs(c, classText), features: c.features }, included: CC.included(c, F),
        need: CC.need(c, F, { ydA, ydB, addPerDay }).map(([k, v]) => [k, v] as [string, string]), needLink: CC.NEED_LINK,
        coverage: cov, delivery: CC.delivery(c, F, { deliveryMinCents: f.delivery_min_cents, ownerLocation: !!pl?.owner_location }), cancelling: CC.cancelling(F),
        reviews: sum && sum.count > 0 ? { ...CC.reviewsHead({ ...sum, rentals: own?.rentals ?? null }, !!own),
          items: sum.items.slice(0, 8).map((r) => ({ rating: r.rating, score: CC.REVIEW.score(r.rating, r.title), body: r.body, by: `${r.name ?? 'A renter'}, ${month(r.month)}${sum.scope === 'fleet' && r.vehicle_label ? `, ${r.vehicle_label}` : ''}`,
            source: r.source_label, rewarded: r.rewarded ? CC.REVIEW.rewarded : null, reply: r.reply ? CC.REVIEW.reply(r.reply) : null })) } : null,
        questions: { title: CC.questionsTitle(c), items: faq.map((q) => ({ question: F(q.question), answer: F(q.answer) })) },
        similar: { title: CC.similarTitle(c), more: `More ${c.make} ${c.model}`, morePath: c.model_hub_path, all: 'See every car' },
        landing: landing.map((l) => ({ label: l.kind === 'location' ? `Car rental in ${l.name}` : `${l.name} in ${s.city}`, path: l.path })),
        places: hubs.places.slice(0, 10).map((p) => ({ label: `${c.make} ${c.model} rental in ${p.name}`, path: p.path })),
        estimate: { words: { ...ESTIMATE_WORDS }, rates: rateRows({ daily: c.daily_rate_cents, weekend: c.weekend_rate_cents, weekly: c.weekly_rate_cents, monthly: c.monthly_rate_cents, multi: c.multi_day_rate_cents ?? null }) }
      },
      tokens: { notice: t.notice!, offerHours: t.offerHours!, fullAge: t.fullAge!, youngA: t.youngA!, youngB: t.youngB!, hst: t.hst! },
      days: cal.days, maxDays: f.max_rental_days, similar: similar.map((x) => card(x, labels)), addons: Array.isArray(addons) && addons.length > 0,
      depth: depthBlocks(depth), promo: promoBlocks,
      gate: f.phone_gate ? { gallery: !!f.phone_gate.gallery, free_photos: f.phone_gate.free_photos, dates: !!f.phone_gate.dates, verify: !!f.phone_gate.verify, allow_unverified: !!f.phone_gate.allow_unverified } : null
    });
  },
  'book.quote': async ({ body }) => {
    const car = (await getFleet()).find((c) => c.slug === body.car);
    if (!car) return fail('not_found', 'This car is no longer listed.', 404);
    const tf = body.tf ?? '10:00'; const tt = body.tt ?? '10:00';
    const [t, f, cal] = await Promise.all([getTokens(), getFacts(), daysOf(car.vehicle_id)]);
    let q: Quote | null = null; let error = '';
    try { q = (await rpc('quote_booking', { p_vehicle: car.vehicle_id, p_pickup: torontoInstant(body.from, tf), p_return: torontoInstant(body.to, tt), p_options: (body.options ?? {}) as never })) as unknown as Quote; }
    catch (e) { error = e instanceof Error ? e.message : 'Not priced'; }
    const problem = timeProblem({ name: `${car.make} ${car.model}`, from: body.from, tf, to: body.to, tt, blocks: cal.blocks, todayIso: torontoToday(), nowMinutes: torontoMinutesNow(),
      noticeMinutes: f.booking_min_notice_minutes, noticeText: t.notice!, turnaroundText: t.turnaround! });
    const labels = { nonRef: t.nonRef!, addDrvPct: t.addDrvPct! };
    const W = ESTIMATE_WORDS;
    const opt = (body.options ?? {}) as { coverage_option?: number };
    // 0102: an example car with dates offers the best real car free for them (the website's SampleMatch)
    let match = null;
    if (car.is_sample) {
      const m = (await rpc('sample_car_match', { p_vehicle: car.vehicle_id, p_pickup: torontoInstant(body.from, tf), p_return: torontoInstant(body.to, tt) }).catch(() => null)) as unknown as
        { slug: string; name: string; label: string; from_cents: number } | null;
      if (m) {
        const price = `from $${(m.from_cents / 100).toLocaleString('en-CA', { minimumFractionDigits: m.from_cents % 100 ? 2 : 0, maximumFractionDigits: 2 })} a day`;
        match = { slug: m.slug, name: m.name, title: `Good news: we have a ${m.name} available for your dates`,
          body: `The ${car.make} ${car.model} is an example car. The ${m.label.replace(/, from \$[\d,.]+ a day$/, '')} is a real car, ${price}. Switch to it and the price beside the form is the real one.` };
      }
    }
    return ok({
      quote: q ? { total_cents: q.total_cents, billable_days: q.billable_days, deposit_cents: q.deposit_cents, available: q.available, problems: q.problems, promo: q.promo ?? null } : null,
      lines: q ? q.lines.map((l) => { const d = describe(l, labels); return { k: d.k, note: d.note, amount: money(l.amount_cents, { cents: true }) }; }) : [],
      hst: q ? money(q.hst_cents, { cents: true }) : '', total: q ? money(q.total_cents, { cents: true }) : '',
      deposit: q ? money(q.deposit_cents) : null, depositHow: q ? (q.deposit_method === 'card_hold' ? W.cardHold : W.refunded) : null,
      km: q ? `${q.km_allowance_total.toLocaleString('en-CA')} km` : null, kmAfter: q ? `then ${money(q.overage_cents_per_km, { cents: true })} per km` : null,
      plan: q && (opt.coverage_option ?? q.coverage.option) === 3 && q.coverage.priced_in_offer ? q.coverage.price_note ?? W.planPriced : null,
      promoOff: q?.promo?.applied ? money(-(q.lines.find((l) => l.charge_type === 'promo_discount')?.amount_cents ?? 0), { cents: true }) : null,
      // REQ-UPSELL: add days for the weekly or monthly rate, from the car's real rates and this quote's rental charge
      nudge: (() => { const u = q ? upsell({ days: q.billable_days, rentalCents: q.lines.find((l) => l.charge_type === 'rental_charge')?.amount_cents ?? 0, weekly: car.weekly_rate_cents, monthly: car.monthly_rate_cents, maxDays: f.max_rental_days }) : null; return u ? { ...upsellText(u), addDays: u.addDays } : null; })(),
      dates: { from: shortDate(body.from), tf: clock(tf), to: shortDate(body.to), tt: clock(tt), days: q?.billable_days ?? null,
        unit: q ? rentalDays(q.billable_days, torontoInstant(body.from, tf), torontoInstant(body.to, tt)).replace(/^\d+ /, '') : null }, problem, error, match
    });
  },
  'book.types': async ({ body }) => {
    const dates = body.from && body.to ? { p_pickup: torontoInstant(body.from, body.tf ?? '10:00'), p_return: torontoInstant(body.to, body.tt ?? '10:00') } : {};
    const rows = (body.type ? await rpc('car_type_prices', { ...dates, p_type: body.type, p_options: (body.options ?? {}) as never }) : await rpc('car_type_prices', dates)) as unknown as TypePrice[] | null;
    return ok(rows ?? []);
  },
  'book.addons': async ({ body }) => {
    const car = (await getFleet()).find((c) => c.slug === body.car);
    if (!car) return ok([]);
    const { addonNotes, addonPrice, selectable } = await import('@/features/addons/model');
    type Opt = import('@/features/addons/model').AddonOption;
    const list = ((await rpc('addons_for_car', { p_vehicle: car.vehicle_id, p_pickup: body.from && body.tf ? torontoInstant(body.from, body.tf) : null,
      p_return: body.to && body.tt ? torontoInstant(body.to, body.tt) : null } as never).catch(() => [])) ?? []) as unknown as Opt[];
    return ok(list.map((o) => ({ code: o.code, name: o.name, description: o.description, photo: o.photo_path ? photoUrl(o.photo_path) : null, price: addonPrice(o), notes: addonNotes(o).join(' · '),
      can: selectable(o), max: o.max_per_booking, available: o.available, per_hour: o.pricing_unit === 'per_hour', min_hours: o.min_hours })));
  },
  'book.wizard': async ({ query }) => {
    const slug = query.get('car') ?? '';
    const [{ wizardProps }, { HEARD_ABOUT, nonRefAllowed }] = await Promise.all([import('@/features/booking/wizard-props'), import('@/features/booking/schema')]);
    const p = await wizardProps(SLUG.test(slug) ? slug : null);
    const c = p.initialCar;
    const cal = c ? await daysOf(c.vehicleId) : { days: {} };
    const today = torontoToday();
    return ok({
      types: p.types ?? [],
      options: p.options.map((o) => ({ slug: o.slug, label: o.label, from: o.from, yearConfirmed: o.yearConfirmed, isSample: o.isSample, instantOk: o.instantOk })),
      car: c ? { slug: c.slug, vehicleId: c.vehicleId, name: c.name, year: c.year, trim: c.trim, cover: c.cover ? photoUrl(c.cover.path) : null, insuranceIncluded: !!c.insuranceIncluded,
        noCreditCard: !!c.noCreditCard, delivery: money(c.delivery), ownerLocation: c.ownerLocation, allowsYoung: c.allowsYoung, isSample: c.isSample, planOffered: c.planOffered !== false, from: c.from } : null,
      rules: p.rules, airports: p.airports.map((a) => ({ code: a.code, name: a.name })), tokens: p.tokens as unknown as Record<string, string>, agreeLine: p.agreeLine, ourAddress: p.ourAddress,
      phone: p.phone ?? null, heard: HEARD_ABOUT as Array<[string, string]>, days: cal.days, nonRefOk: nonRefAllowed(addDays(today, 365), today, p.rules.nonRefMinDays), today,
      acks: { card: CARD_ACK, opcf: OPCF_ACK }, textLater: TEXT_LATER,
      estimate: c ? { words: { ...ESTIMATE_WORDS }, rates: rateRows({ daily: c.daily, weekend: c.weekend, weekly: c.weekly, monthly: c.monthly, multi: c.multi ?? null }) } : null
    });
  },
  'book.check': async ({ body }) => {
    // the website's own check of the form (schema.ts), one step at a time, with the times' problem on step 1
    const [{ checkRequest, emptyRequest, stepOfKey, migrateExtras }, { rules }, { requestAccount }] = await Promise.all([import('@/features/booking/schema'), import('@/server/booking-data'), import('@/server/actions/booking')]);
    const d = migrateExtras({ ...emptyRequest(), ...(body.data as object) } as ReturnType<typeof emptyRequest>);
    const [r, fleet, acc] = await Promise.all([rules(), getFleet(), requestAccount()]);
    const car = fleet.find((c) => c.slug === d.car);
    const emailOptional = acc.ok && acc.data.signedIn && !acc.data.email;
    const all = checkRequest(d, r, { todayIso: torontoToday(), nowMinutes: torontoMinutesNow(), knownCar: !!car, emailOptional, insuranceIncluded: !!car?.insurance_included });
    if (body.step === 1 && car && d.from && d.to && !all.dates) {
      const [t, cal] = await Promise.all([getTokens(), daysOf(car.vehicle_id)]);
      const problem = timeProblem({ name: `${car.make} ${car.model}`, from: d.from, tf: d.tf, to: d.to, tt: d.tt, blocks: cal.blocks, todayIso: torontoToday(), nowMinutes: torontoMinutesNow(),
        noticeMinutes: r.noticeMinutes, noticeText: t.notice!, turnaroundText: t.turnaround! });
      if (problem) all.dates = problem;
    }
    if (body.step === 3 && car && !car.insurance_included && d.coverage === '2' && d.coverageCard && d.from && d.to && !all.coverageCard) {
      const { coverageCardCheck } = await import('@/server/actions/booking');
      const cc = await coverageCardCheck({ car: d.car, from: d.from, to: d.to, card: d.coverageCard, ack: true });
      if (cc && cc.result !== 'covered') all.coverageCard = 'This card does not cover this car. Pick another card from the list, or choose OPCF 27 or the Protection Plan.';
    }
    return ok({ errors: Object.fromEntries(Object.entries(all).filter(([k]) => stepOfKey(k) === body.step)) });
  },
  'book.cards': async () => ok(await (await import('@/server/actions/booking')).coverageCards()),
  'book.cardCheck': async ({ body }) => {
    const r = await (await import('@/server/actions/booking')).coverageCardCheck({ car: body.car, from: body.from, to: body.to, card: body.card, ack: true });
    return ok(r ? { result: r.result, message: r.message, lines: (await import('@/features/coverage/cards')).coverAmountLines(r) } : null);
  },
  'book.draft': async () => {
    const r = await (await import('@/server/actions/booking')).loadRequestDraft(null);
    return ok(r.ok && r.data ? { data: r.data.data as unknown as Record<string, unknown>, step: r.data.step } : null);
  },
  'book.draftSave': async ({ body }) => {
    const r = await (await import('@/server/actions/booking')).saveRequestDraft({ data: body.data as never, step: body.step, token: null });
    return r.ok ? ok({ savedAt: r.data.savedAt }) : fail(r.code, r.message);
  },
  'book.sent': async ({ params }) => {
    const number = decodeURIComponent(params.number ?? '');
    if (!/^[A-Z0-9-]{3,30}$/i.test(number)) return fail('not_found', 'Not found.', 404);
    const [s, f, t] = await Promise.all([getSettings(), getFacts(), getTokens()]);
    const enquiry = /^EQ-/i.test(number);
    const hasMatch = enquiry ? !!(await rpc('enquiry_has_match', { p_reference: number }).catch(() => false)) : false;
    return ok({ enquiry, hasMatch, tokens: { brand: s.brand_name, reply: t.reply ?? '', offerHours: t.offerHours ?? '', verifyHours: t.verifyHours ?? '', depLead: t.depLead ?? '', depWhen: t.depWhen ?? '' },
      bookings: f.email_aliases.bookings ?? null, phone: s.phone, phoneDisplay: s.phone_display });
  }
  ,
  'book.address': async ({ query }) => {
    // the same lookup as the website's /api/address (one session token per lookup, 3 characters at least)
    const q = (query.get('q') ?? '').slice(0, 120);
    if (q.trim().length < 3) return ok({ items: [], limited: false });
    const s = query.get('s') ?? '';
    const m = await (await import('@/integrations/maps')).maps();
    const token = /^[A-Za-z0-9_-]{8,64}$/.test(s) ? s : crypto.randomUUID();
    const r = m.suggest ? await m.suggest(q, token, { anywhere: false }) : { items: await m.autocomplete(q, token, { anywhere: false }), limited: false };
    return ok({ items: r.items.map((x: { id: string; label: string }) => ({ id: x.id, label: x.label })), limited: !!r.limited });
  },
  'book.referrers': async ({ query }) => ok(await (await import('@/server/actions/booking')).searchReferrers(query.get('q') ?? '')),
  'book.coverQuote': async ({ body }) => ok({ id: await (await import('@/server/actions/cover-quote')).checkoutCoverQuote(body).catch(() => null) }),
  'book.gate': async ({ body }) => {
    const a = await import('@/server/actions/phone-gate');
    const r = body.action === 'code' ? await a.phoneGateSendCode({ phone: body.phone, gate: body.gate, vid: body.vid })
      : await a.phoneGateSave({ phone: body.phone, gate: body.gate, vid: body.vid, code: body.code ?? null, page: body.page ?? null, marketing: false });
    return r.ok ? ok(r.data) : fail(r.code ?? 'refused', r.message);
  },
  'book.game': async ({ body, req }) => {
    // the website's own steps (GameGate, BookingGame, GamePopup): the settings and the reveal are the browser's reads, the rest is /api/games
    if (body.action === 'cfg') return ok((await rpc('game_cfg', {}).catch(() => null)) as unknown as Record<string, unknown> | null);
    const token = typeof body.p.token === 'string' && /^[0-9a-f]{64}$/.test(body.p.token) ? body.p.token : null;
    if (body.action === 'reveal') { if (token) await rpc('game_reveal', { p_token: token }).catch(() => undefined); return ok({ ok: true }); }
    const { POST } = await import('@/app/api/games/route');
    const sent = body.action === 'claim' ? body.p : { action: body.action, p: body.action === 'start' ? { ...body.p, context: 'booking' } : body.p };
    const headers = new Headers({ 'content-type': 'application/json' });
    for (const h of ['user-agent', 'x-forwarded-for', 'cf-connecting-ip', 'x-real-ip', 'host', 'cf-ipcity', 'cf-region-code', 'cf-ipcountry']) { const v = req.headers.get(h); if (v) headers.set(h, v); }
    const res = await POST(new Request(req.url, { method: 'POST', headers, body: JSON.stringify(sent) }));
    if (res.status >= 500) return fail('unavailable', 'The game is not available right now. Try again later.', 503);
    return ok((await res.json().catch(() => null)) as Record<string, unknown> | null);
  },
  'book.prefill': async ({ body }) => {
    // the website's wizard fills from requestAccount and profile-fill.ts; only empty fields are filled, so what was typed wins
    const [{ requestAccount }, pf, { emptyRequest, migrateExtras }, { rules }, { formatPhone }] = await Promise.all([import('@/server/actions/booking'), import('@/features/booking/profile-fill'),
      import('@/features/booking/schema'), import('@/server/booking-data'), import('@/features/auth/phone')]);
    const acc = await requestAccount();
    if (!acc.ok || !acc.data.signedIn) return ok(null);
    const a = acc.data; const prof = a.profile;
    const d0 = migrateExtras({ ...emptyRequest(), ...(body.data as object) } as ReturnType<typeof emptyRequest>);
    const ph = a.phone ?? prof?.mobile ?? null;
    const base = { ...d0, phone: d0.phone || (ph ? formatPhone(ph) : ''), email: d0.email || (a.email ?? '') };
    const f = prof ? pf.fillFromProfile(base, prof, await rules()) : { data: base, filled: [] as string[] };
    const channel = a.phone ? (a.email ? 'both' : 'text') : 'email';
    return ok({ data: f.data as unknown as Record<string, unknown>, filled: f.filled, notes: prof ? pf.profileFlags(prof, { todayIso: torontoToday(), returnIso: d0.to || null }) : [],
      onFile: prof ? pf.driversToOffer(f.data, prof).map((x) => ({ label: x.full_name, row: pf.driverRow(x) as unknown as Record<string, string> })) : [],
      licence: prof?.licence ? pf.licenceWords(prof.licence) : null, address: prof?.address ? pf.addressWords(prof.address) : null, email: a.email, phone: a.phone, emailOptional: !a.email,
      channel, channelHint: a.phone ? `We text ${formatPhone(a.phone)}. Signed documents and receipts are still emailed.` : TEXT_LATER,
      discounts: a.discounts.map((x) => ({ code: x.code, what: x.what, days_left: x.days_left })), canBookNow: a.canBookNow, cardsOn: a.cardsOn });
  }
};
