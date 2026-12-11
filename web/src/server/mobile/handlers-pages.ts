import 'server-only';
import type { PAGES_ROUTES } from '@/features/mobile-api/routes-pages';
import type { Handler } from './routes';
import { fail, ok } from './reply';

// REQ-844 slice 1: handlers for public pages and SEO families (routes in src/features/mobile-api/routes-pages.ts). Each is a thin call to what
// the website already runs for the same page: a server action, a read of src/server, or an existing route.
export const PAGES_HANDLERS: { [I in keyof typeof PAGES_ROUTES]: Handler<I> } = {
  'content.path': async ({ query }) => {
    const full = query.get('path') ?? '';
    const path = full.split(/[?#]/)[0]!.replace(/\/+$/, '') || '/';
    if (!/^\/[a-z0-9/_.-]{0,300}$/i.test(path)) return fail('not_found', 'This page is not in the app.', 404);
    const qs = full.includes('?') ? full.slice(full.indexOf('?')).split('#')[0]! : '';
    // group B pages read the link's query (?vehicle=, ?from=, ?src=), as the site's pages read their search params
    const doc = (await (await import('./content-seo-a')).seoPageA(path)) ?? (await (await import('./content-seo-b')).seoPageB(path + qs));
    return doc ? ok(doc) : fail('not_found', 'This page is not in the app.', 404);
  },
  // ---- group A handlers
  'pages.vinModels': async ({ query }) => (await import('@/server/actions/vin')).vinModels(query.get('make') ?? '', Number(query.get('year')) || 0),
  'pages.vinLookup': async ({ body }) => {
    const r = await (await import('@/server/actions/apply')).lookupVin(body.vin);
    return r.ok ? ok({ decode: (r.data.decode ?? null) as never }) : r;
  },
  'pages.ownerApply': async ({ body }) => {
    const fd = new FormData();
    for (const [k, x] of Object.entries(body.fields)) if (typeof x === 'string') fd.set(k, x);
    fd.set('cf-turnstile-response', body.turnstile ?? '');
    return (await import('@/server/actions/leads')).submitOwnerApplication(null, fd);
  },
  // ---- end group A
  // ---- group B handlers
  // a public page's form: the web form's own server action, its FormData built as the web form posts it (seo-b/forms.ts)
  'pagesb.form': async ({ body }) => {
    const F = await import('./seo-b/forms');
    const v = body.fields;
    const one = (k: string) => (typeof v[k] === 'string' ? (v[k] as string) : '');
    const fd = new FormData();
    for (const [k, x] of Object.entries(v)) if (typeof x === 'string' && !k.startsWith('q:')) fd.set(k, x); else if (x === true) fd.set(k, 'yes');
    fd.set('cf-turnstile-response', body.turnstile ?? '');
    switch (body.form) {
      case 'place': {
        const r = await (await import('@/server/actions/leads')).submitPlaceLead(null, fd);
        if (!r.ok) return r;
        const { getSettings, replyText } = await import('@/lib/site');
        return ok(F.placeDone(replyText(await getSettings())));
      }
      case 'chauffeur': { const r = await (await import('@/server/actions/chauffeur')).submitChauffeur(null, fd); return r.ok ? ok(F.chauffeurDone(r.data.reference)) : r; }
      case 'partner': { const r = await (await import('@/server/actions/partner-signup')).submitPartnerSignup(null, fd); return r.ok ? ok(F.partnerDone) : r; }
      case 'referral': { const r = await (await import('@/server/actions/referral')).submitReferralPartner(null, fd); return r.ok ? ok(F.referralDone) : r; }
      // the vehicle pages' lead form (features/vehicles/LeadForm.tsx)
      case 'vehicle': { const r = await (await import('@/server/actions/leads')).submitVehicleLead(null, fd); return r.ok ? ok(F.vehicleDone) : r; }
      case 'software': { const r = await (await import('@/server/actions/leads')).submitSoftwareLead(null, fd); return r.ok ? ok(F.softwareDone) : r; }
      case 'tracker': {
        const r = await (await import('@/server/actions/trackers')).submitTrackerWaitlist(null, fd);
        if (!r.ok) return r;
        const x = await (await import('@/features/trackers/data')).trackerFacts();
        return x ? ok(F.trackerDone(r.data.tier, x.f)) : fail('not_found', 'This page is not in the app.', 404);
      }
      case 'careers': {
        const answers: Record<string, string | string[]> = {};
        for (const [k, x] of Object.entries(v)) if (k.startsWith('q:')) answers[k.slice(2)] = Array.isArray(x) ? x.filter((y): y is string => typeof y === 'string') : String(x ?? '');
        const city = one('city');
        const r = await (await import('@/server/actions/careers')).submitApplication({ role: one('role'), full_name: one('full_name'), email: one('email'), phone: one('phone'), profile_name: one('profile_name'),
          answers, src: one('src') || null, utm: {}, location: v.city !== undefined ? { city, region: one('region'), country: one('country') || 'CA' } : undefined, ref: null, by: null, turnstile: body.turnstile ?? null, website: '' });
        if (!r.ok && r.code === 'outside_area') return ok(F.careersAway(r.remote_slug ?? null, r.remote_title ?? null, one('full_name'), one('email')));
        if (!r.ok) return { ok: false as const, code: r.code, message: r.message, ...(r.errors ? { fieldErrors: Object.fromEntries(Object.entries(r.errors).map(([k, m]) => [['full_name', 'email', 'phone', 'city', 'location_city', 'profile_name'].includes(k) ? (k === 'location_city' ? 'city' : k) : `q:${k}`, m])) } : {}) };
        return ok(F.careersDone(r, one('email')));
      }
    }
  },
  // gift cards (/gift-cards, features/gift-cards/GiftBuy.tsx): the same server actions as the web form
  'pagesb.giftPrice': async ({ body }) => (await import('@/server/actions/gift-cards')).giftRentalPrice(body.vehicle, body.days),
  'pagesb.giftStart': async ({ body }) => (await import('@/server/actions/gift-cards')).startGiftPurchase({ ...body, amount_cents: body.amount_cents ?? null, vehicle_id: body.vehicle_id ?? null, days: body.days ?? null }),
  'pagesb.giftFake': async ({ params, body }) => (await import('@/server/actions/gift-cards')).fakeConfirmGift(params.id!, body.intentId, { number: body.number, name: body.name, exp: body.exp }),
  'pagesb.giftFinish': async ({ params, body }) => (await import('@/server/actions/gift-cards')).finishGiftPurchase(params.id!, body.intentId),
  // ---- end group B
};
