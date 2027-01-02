import 'server-only';
import type { RENTER_ROUTES } from '@/features/mobile-api/routes-renter';
import type { Handler } from './routes';
import { fail, ok } from './reply';

// REQ-844 slice 1: handlers for the renter's booking pages (routes in src/features/mobile-api/routes-renter.ts). Each is a thin call to what
// the website already runs for the same page: a server action, a read of src/server, or an existing route.
const mine = async (number: string) => (await import('@/server/portal/data')).myBooking(number);
const portal = () => import('@/server/actions/portal');
const views = () => import('./renter-views');
const pages = () => import('./renter-pages');
const or404 = <T>(v: T | null) => (v ? ok(v) : fail('not_found', 'Not found.', 404));

export const RENTER_HANDLERS: { [I in keyof typeof RENTER_ROUTES]: Handler<I> } = {
  'renter.home': async (c) => ok(await (await views()).homeView({ id: c.user!.id, email: c.user!.email })),
  'renter.booking': async ({ params }) => { const { user, b } = await mine(params.number!); return ok((await import('./site-signing')).signOnSite(await (await views()).bookingView(user, b), b.booking_number, (await import('@/features/portal/sign-pay')).signPayOf(b).step === 'sign')); },
  'renter.offer': async ({ params }) => { const { user, b } = await mine(params.number!); return ok(await (await pages()).offerView(user, b)); },
  'renter.cancel': async ({ params }) => { const { user, b } = await mine(params.number!); return ok(await (await pages()).cancelView(user, b)); },
  'renter.change': async ({ params }) => { const { user, b } = await mine(params.number!); return ok(await (await pages()).changeView(user, b)); },
  'renter.extend': async ({ params }) => { const { user, b } = await mine(params.number!); return ok(await (await pages()).extendView(user, b)); },
  'renter.checkout': async ({ params }) => { const { user, b } = await mine(params.number!); return ok(await (await pages()).checkoutView(user, b)); },
  'renter.tip': async ({ params }) => {
    const { b } = await mine(params.number!);
    const { rpc } = await import('@/lib/db/repo');
    const o = await rpc('server_tip_options', { p_booking: b.id }, { role: 'service_role' }).catch(() => null) as unknown as import('@/features/mobile-api/renter-views').TipOptionsView | null;
    return ok({ number: b.booking_number, tips: o?.on ? o : null });
  },
  'renter.accident': async ({ params }) => { const { user, b } = await mine(params.number!); return ok(await (await pages()).accidentView(user, b)); },
  'renter.review': async ({ params }) => { const { user, b } = await mine(params.number!); return ok(await (await pages()).reviewView(user, b)); },
  'renter.rideshare': async ({ params }) => { const { user, b } = await mine(params.number!); return ok(await (await pages()).rideshareView(user, b)); },
  'renter.walkthrough': async ({ params }) => { const { user, b } = await mine(params.number!); return or404(await (await pages()).walkView(user, b)); },
  'renter.report': async ({ params }) => { const { user, b } = await mine(params.number!); return or404(await (await pages()).reportView(user, b)); },
  'renter.checkinVisit': async ({ params }) => { const { user, b } = await mine(params.number!); return ok(await (await pages()).checkinVisitView(user, b)); },
  'renter.addonPay': async ({ params }) => { const { user, b } = await mine(params.number!); return ok(await (await pages()).addonPayView(user, b)); },
  'renter.verify': async ({ params }) => { const { user, b } = await mine(params.number!); return ok(await (await pages()).verifyView(user, b)); },
  'renter.returnLink': async ({ params }) => {
    const { user, b } = await mine(params.number!);
    const { rpc } = await import('@/lib/db/repo');
    const token = (await rpc('server_return_link', { p_booking: b.id, p_user: user.id }, { role: 'service_role', skipViewAs: true }).catch(() => null)) as unknown as string | null;
    return token ? ok({ token }) : fail('not_found', 'Not found.', 404);
  },

  'renter.withdraw': async ({ params }) => (await portal()).withdrawRequest(params.number!),
  'renter.reopen': async ({ params, body }) => (await import('@/server/actions/reopen-ask')).askReopenOffer(params.number!, body.pickup ?? null),
  'renter.changePreview': async ({ params, body }) => (await portal()).previewChange(params.number!, { pickup_at: body.pickup_at, return_at: body.return_at }),
  'renter.changeAsk': async ({ params, body }) => (await portal()).requestChange(params.number!, { pickup_at: body.pickup_at, return_at: body.return_at }, body.note ?? ''),
  'renter.changeWithdraw': async ({ params }) => (await portal()).withdrawChange(params.number!, params.id!),
  // the amendment's signing session (0154), as the site's ChangeAnswer runs it
  'renter.changeEsign': async ({ params, body }) => {
    const e = await import('@/server/actions/esign');
    const ctx = { kind: 'amendment' as const, number: params.number!, requestId: params.id! };
    if (body.op === 'start') return e.esignStart(ctx);
    if (!body.session) return fail('invalid', 'The signing has ended. Start again.');
    if (body.op === 'send_code') return e.esignSendCode(ctx, body.session, body.channel ?? 'sms');
    if (body.op === 'check_code') return e.esignCheckCode(ctx, body.session, body.code ?? '');
    if (!body.step) return fail('invalid', 'Nothing to record.');
    return e.esignStep(ctx, body.session, body.step as never);
  },
  'renter.changeAccept': async ({ params, body }) => (await portal()).acceptChange(params.number!, params.id!, { agree: body.agree, stamp: body.stamp, session: body.session, drawnPath: body.drawnPath }),
  'renter.changePay': async ({ params }) => (await portal()).retryChangePayment(params.number!, params.id!),
  'renter.changeDecline': async ({ params, body }) => (await portal()).declineChangeProposal(params.number!, params.id!, body.reason ?? ''),
  'renter.extendOption': async ({ params, body }) => (await portal()).extendWithOption(params.number!, body.option),
  'renter.extendWithdraw': async ({ params }) => (await portal()).withdrawExtension(params.number!, params.id!),
  'renter.extendLink': async ({ params }) => (await portal()).extensionPayLink(params.number!, params.id!),
  // the balance's pay link (0132): the site's form action, which answers with the link's address (next)
  'renter.balancePay': async ({ params }) => {
    const { b } = await mine(params.number!);
    const form = new FormData(); form.set('booking', b.id);
    // REQ-1314: what the app shows is the part due on a payment plan; without a plan this is the whole balance
    form.set('part', 'due');
    // the action ends in redirect() to the pay page: the mobile API answers with that address as next (respond.ts)
    return (await import('@/server/actions/balance')).renterPayBalance(form);
  },
  // 7526 (REQ-1346): the charges after the return, the same action
  'renter.laterPay': async ({ params }) => {
    const { b } = await mine(params.number!);
    const form = new FormData(); form.set('booking', b.id); form.set('covers', 'later');
    return (await import('@/server/actions/balance')).renterPayBalance(form);
  },
  // by card: the payment link to open; options.card false (card payments off): the tip is pledged, paid by e-Transfer or cash (TipPicker)
  'renter.tipAdd': async ({ params, body }) => {
    const t = await import('@/server/actions/tips');
    const { rpc } = await import('@/lib/db/repo');
    const { b } = await mine(params.number!);
    const o = await rpc('server_tip_options', { p_booking: b.id }, { role: 'service_role' }).catch(() => null) as unknown as { card?: boolean } | null;
    return o?.card === false ? t.pledgeTip(params.number!, body.cents, body.percent ?? null, body.source) : t.addTip(params.number!, body.cents, body.percent ?? null, body.source);
  },
  'renter.reviewSend': async ({ params, body }) => (await portal()).submitReview(params.number!, { rating: body.rating, title: body.title ?? '', body: body.body ?? '', consent: body.consent }),
  // the review helper's counters and "I already left a review", by the booking's own review token (as the site's page reads it)
  'renter.reviewHelper': async ({ params, body }) => {
    const { user, b } = await mine(params.number!);
    const token = await (await import('@/lib/db/repo')).rpc('renter_review_token', { p_booking: b.id, p_by: user.id }, { role: 'service_role' }).catch(() => null) as string | null;
    return (await import('@/server/actions/review-helper')).reviewHelperAct(token ?? '', body.act);
  },
  'renter.rideshareMake': async ({ params, body }) => (await import('@/server/actions/renter-extras')).requestRideshareDocs(params.number!, body.platforms, body.other ?? ''),
  'renter.walkGot': async ({ params, body }) => (await import('@/server/actions/walkthrough')).walkthroughGotIt(params.number!, body.step),
  'renter.checkinBook': async ({ params, body }) => (await import('@/server/actions/checkins')).bookCheckin(params.number!, { slot_at: body.slot_at, place: body.place, note: body.note, cancel: body.cancel }),
  'renter.infoReply': async ({ params, body }) => (await portal()).replyInfo(params.number!, params.id!, body.body),
  'renter.bookNow': async ({ params }) => (await import('@/server/actions/book-now')).requestBookNow(params.number!),
  'renter.linkedSeen': async () => (await portal()).dismissLinkedNotice(),
  'renter.requestNote': async ({ params, body }) => (await portal()).addRequestNote(params.number!, body.body),
  // MyProtection's change or withdraw; the answer is worded by the site's resultText
  'renter.protection': async ({ params, body }) => {
    const r = await (await portal()).changeProtection(params.number!, { ...body, to: body.to as 1 | 2 | 3 | undefined });
    if (!r.ok) return r;
    const { resultText } = await import('@/features/protection/model');
    return ok({ text: body.withdraw ? 'Withdrawn: your protection stays as it is.' : resultText(r.data as never) });
  },
  'renter.protectionProof': async ({ params, body }) => (await portal()).protectionProofUpload(params.number!, body.contentType, body.size),
  'renter.addonAdd': async ({ params, body }) => (await import('@/server/actions/addons')).buyAddon(params.number!, { code: body.code, quantity: body.quantity, hours: body.hours ?? null }),
  'renter.driverLink': async ({ params }) => (await portal()).resendDriverLink(params.number!, params.id!),
  'renter.secondary': async ({ params, body }) => (await import('@/server/actions/renter-extras')).saveSecondaryContact({ ...body, booking: params.number! }),
  'renter.details': async ({ params, body }) => (await portal()).completeAgreementDetails(params.number!, Object.fromEntries(Object.entries(body.p).map(([k, v]) => [k, String(v ?? '')]))),
  'renter.licenceConfirm': async ({ params }) => (await portal()).confirmLicenceRead(params.number!, params.id!),
  // the card coverage picker (CardPicker): check a card against this car, confirm it, or ask for the Protection Plan instead
  'renter.cardCheck': async ({ params, body }) => {
    const p = await portal();
    if (body.op === 'preview') return p.previewCardCoverage(params.number!, body.card ?? null) as never;
    if (body.op === 'plan') return p.requestProtectionPlan(params.number!, body.note ?? '') as never;
    return p.confirmCardCoverage(params.number!, !!body.ticked, '', { id: body.card ?? null, other: body.card ? null : body.other ?? null }) as never;
  },
  'renter.mainDriver': async ({ params, body }) => (await portal()).addMainDriver(params.number!, body),
  'renter.agreementPrepare': async ({ params }) => (await portal()).prepareAgreement(params.number!),
  'renter.receiptEmail': async ({ body }) => (await import('@/server/actions/phone-auth')).saveAccountEmail(body.email),
  // ReviewPhotos: the site's own upload, then the photo joins the review (and its points) at once
  'renter.reviewPhoto': async ({ params, req }) => {
    const got = await req.formData();
    got.set('number', params.number!);
    const { POST } = await import('@/app/api/review-photo/route');
    const r = (await (await POST(new Request(req.url, { method: 'POST', body: got }))).json()) as { ok: boolean; path?: string; message?: string };
    return r.ok && r.path ? (await import('@/server/actions/renter-extras')).setReviewPhotos(params.number!, [r.path], true) : fail('refused', r.message ?? 'The photo could not be uploaded.');
  },
  'renter.pickup': async ({ params }) => { const { user, b } = await mine(params.number!); return ok(await (await pages()).pickupView(user, b)); },
  'renter.dashRead': async ({ params, req }) => { const { b } = await mine(params.number!); return (await import('./dash')).dashRead(req, { booking: b.id }); },
  'renter.identityCheck': async ({ params, req }) => {
    const { b } = await mine(params.number!);
    const got = await req.formData();
    const form = new FormData();
    form.set('booking', b.id);
    for (const k of ['front', 'selfie']) { const file = got.get(k); if (file) form.set(k, file); }
    const r = await (await import('@/server/actions/pickup-identity')).pickupIdentityCheck(form);
    return r.ok ? r : fail('refused', r.message);
  },
  // GiftPay: apply, remove, add a code (then apply it), or confirm with gift cards when they pay it all
  'renter.gift': async ({ params, body }) => {
    const g = await import('@/server/actions/gift-cards');
    if (body.op === 'apply') return g.applyGiftCard(params.number!, body.id ?? '');
    if (body.op === 'remove') return g.removeGiftCard(params.number!, body.id ?? '');
    if (body.op === 'pay') return g.payWithGiftCards(params.number!);
    const c = await g.claimGiftCard(body.code ?? '');
    return c.ok ? g.applyGiftCard(params.number!, c.data.card.id) : c;
  },
  'renter.etransfer': async ({ params, req }) => {
    const got = await req.formData();
    const form = new FormData();
    form.set('booking_number', params.number!);
    for (const k of ['amount', 'covers', 'sender_name']) form.set(k, String(got.get(k) ?? ''));
    const file = got.get('file');
    if (file) form.set('proof', file);
    return (await import('@/server/actions/etransfer-renter')).renterReportEtransfer(form);
  }
};
