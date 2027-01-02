import 'server-only';
import { rpc } from '@/lib/db/repo';
import { getSettings } from '@/lib/site';
import type { ACCOUNT_ROUTES } from '@/features/mobile-api/routes-account';
import type { Ctx, Handler } from './routes';
import { asUser, fail, ok, SR } from './reply';
import { codeOf } from '@/features/mobile-api/respond';

// REQ-844 slice 1: handlers for the renter's account pages and link pages (routes in src/features/mobile-api/routes-account.ts). Each is a thin call to what
// the website already runs for the same page: a server action, a read of src/server, or an existing route. The link pages
// read exactly what the website's token page reads, as the service role, with the token as the key.
type Id = keyof typeof ACCOUNT_ROUTES;
const me = (c: Ctx<Id>) => ({ id: c.user!.id, email: c.user!.email });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const S = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));

/** Where an existing link route sends the browser (a short-lived signed file link, or a social page), or null. */
const where = (res: Response) => (res.status >= 300 && res.status < 400 ? res.headers.get('location') : null);
const linkOf = (res: Response, missing = 'Not found.') => { const url = where(res); return url && !/\/sign-in\?/.test(url) ? ok({ url }) : fail('not_found', missing, 404); };
/** The answer of an existing JSON route, as the envelope. */
async function passOn(res: Response) {
  const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.ok && j.ok !== false) { const data = { ...j }; delete data.ok; return ok(data); }
  return { ...fail(codeOf(res.status), S(j.message ?? j.error) || 'Not done. Try again.'), status: res.status >= 400 ? res.status : 400 };
}
/** The app's photo as the form the site's own upload reads, with extra fields. */
async function formOf(req: Request, extra: Record<string, string> = {}): Promise<Request> {
  const form = await req.formData();
  for (const [k, v] of Object.entries(extra)) form.set(k, v);
  const headers = new Headers();
  for (const h of ['user-agent', 'x-forwarded-for', 'cf-connecting-ip', 'x-real-ip', 'host']) { const v = req.headers.get(h); if (v) headers.set(h, v); }
  return new Request(req.url, { method: 'POST', body: form, headers });
}
const jsonReq = (req: Request, body: unknown) => {
  const headers = new Headers({ 'content-type': 'application/json' });
  for (const h of ['user-agent', 'x-forwarded-for', 'cf-connecting-ip', 'host']) { const v = req.headers.get(h); if (v) headers.set(h, v); }
  return new Request(req.url, { method: 'POST', headers, body: JSON.stringify(body) });
};
const params = <T extends Record<string, string>>(p: T) => ({ params: Promise.resolve(p) });

export const ACCOUNT_HANDLERS: { [I in Id]: Handler<I> } = {
  // ---------------------------------------------------------------- the account frame (app/account/layout.tsx)
  'account.shell': async (c) => {
    const { GUIDE_NAME, GUIDE_PATH, guideBanner } = await import('@/server/guides');
    const show = await guideBanner(me(c).id, 'renter').catch(() => false);
    return ok({ email: me(c).email ?? '', guide: show ? { href: GUIDE_PATH.renter, name: GUIDE_NAME.renter } : null });
  },
  'account.guideDismiss': async () => (await import('@/server/actions/guides')).dismissGuideBanner('renter'),
  // ---------------------------------------------------------------- /account/documents
  'account.documents': async (c) => {
    const { myBookings, myDocuments } = await import('@/server/portal/data');
    const [docs, trips] = await Promise.all([myDocuments(me(c)), myBookings(me(c)).catch(() => [])]);
    return ok({ docs: docs as never, reports: trips.filter((b) => ['on_rent', 'returned', 'closed'].includes(b.status)).map((b) => b.booking_number) });
  },
  'account.document': async (c) => {
    const { GET } = await import('@/app/account/documents/[id]/route');
    return linkOf(await GET(c.req, params({ id: c.params.id! })), 'This document is not available.');
  },
  // ---------------------------------------------------------------- /account/gift-cards
  'account.giftCards': async (c) => ok(((await rpc('server_my_gift_cards', { p_user: me(c).id }, SR).catch(() => null)) as never) ?? { cards: [], sent: [], balance_cents: 0 }),
  'account.giftClaim': async ({ body }) => (await import('@/server/actions/gift-cards')).claimGiftCard(body.code),
  // ---------------------------------------------------------------- /account/guide
  'account.guide': async (c) => {
    const [{ guideFor }, s] = await Promise.all([import('@/server/guides'), getSettings()]);
    const g = await guideFor(me(c), 'renter');
    return ok({ title: g.title, promise: g.promise, signin_url: g.signin_url, lands_on: g.lands_on, version: g.version, published_at: g.published_at, sections: g.sections,
      pdf: g.pdf ? { generated_at: g.pdf.generated_at, stale: g.pdf.stale } : null, site: s.site_url, public_email: s.public_email ?? null, phone_display: s.phone_display ?? null, phone: s.phone ?? null });
  },
  'account.guidePdf': async (c) => {
    const { GET } = await import('@/app/guide-pdf/[portal]/route');
    return linkOf(await GET(c.req, params({ portal: 'renter' })), 'No PDF is stored yet.');
  },
  // ---------------------------------------------------------------- /account/incident
  'account.incident': async (c) => {
    const q = (c.query.get('b') ?? '').toUpperCase();
    const b = /^[A-Z]{1,4}-[0-9A-Z]{1,12}$/.test(q) ? q : '';
    const [d, s] = await Promise.all([rpc('server_incident_digital', { p_by: me(c).id, p: { booking: b } }, SR), getSettings()]);
    return ok({ digital: d, site: s.site_url });
  },
  'account.incidentDoc': async (c) => {
    const { GET } = await import('@/app/account/incident/doc/[id]/route');
    return linkOf(await GET(c.req, params({ id: c.params.id! })), 'This document is not available.');
  },
  'account.accidentMedia': async (c) => {
    if (!UUID.test(c.params.booking ?? '')) return fail('invalid', 'Not permitted.', 400);
    const { POST } = await import('@/app/api/accident-media/route');
    return passOn(await POST(await formOf(c.req, { booking: c.params.booking! })));
  },
  'account.accidentReport': async (c) => {
    const { body } = c;
    // the same check and the same payload as the site's form (features/accident-card/report.ts)
    const { draftPayload, draftProblem, emptyDraft } = await import('@/features/accident-card/report');
    const d = { ...emptyDraft(), ...(body.draft as object) } as ReturnType<typeof emptyDraft>;
    const problem = draftProblem(d);
    if (problem) return fail('invalid', problem);
    // REQ-1370: queued behind its photos and sent again after a lost answer, it is one report
    return (await import('@/server/once')).onceFor(me(c).id, body.save_key, async () => (await import('@/server/actions/accident')).renterAccidentReport(body.number, draftPayload(body.booking, d)));
  },
  'account.accidentMore': async (c) => (await import('@/server/once')).onceFor(me(c).id, c.body.save_key, async () => (await import('@/server/actions/accident')).renterAccidentMedia(c.body.number, c.body.incident, c.body.media)),
  // ---------------------------------------------------------------- /account/profile
  'account.profile': async (c) => {
    const u = me(c);
    const [{ myProfile }, { notifyReach, signInState }, { selfProfile }] = await Promise.all([import('@/server/portal/data'), import('@/server/sign-in-settings'), import('@/server/self-profile')]);
    const [p, si, nc, sp, sc, bd, pm] = await Promise.all([myProfile(u), signInState(u.id), notifyReach(u.id), selfProfile(u.id),
      rpc('server_secondary_contact', { p_by: u.id }, SR).then((x) => (x as unknown as { profile: unknown }).profile).catch(() => null),
      rpc('my_rewards', {}, asUser(u.id)).then((x) => (x as unknown as { birthday?: unknown }).birthday ?? null).catch(() => null),
      rpc('server_profile_missing' as never, { p_user: u.id } as never, SR).then((x) => x as never).catch(() => null)]);
    return ok({ missing: pm, email: u.email, renter: (p.renter ?? null) as never, user: (p.user ?? null) as never, cards: (p.cards ?? []) as never, drivers: (p.drivers ?? []) as never,
      sign_in: si as never, reach: nc as never, self: sp as never, secondary: sc as never, birthday: bd as never });
  },
  'account.profileAct': async ({ body }) => {
    const p = body.p;
    switch (body.action) {
      case 'details': return (await import('@/server/actions/portal')).saveProfile({ mobile: S(p.mobile), address_line1: S(p.address_line1), address_line2: S(p.address_line2), city: S(p.city),
        province: S(p.province), postal_code: S(p.postal_code), country: S(p.country) });
      case 'secondary': return (await import('@/server/actions/renter-extras')).saveSecondaryContact({ name: S(p.name), relationship: S(p.relationship), phone: S(p.phone), email: S(p.email), scope: 'profile' });
      case 'birthday': return (await import('@/server/actions/rewards')).saveBirthday(p.month ? Number(p.month) : null, p.day ? Number(p.day) : null, p.year ? Number(p.year) : null);
      case 'display_name': return (await import('@/server/actions/ops')).opsAct('display_name_save', { display_name: S(p.display_name) });
      case 'name_change': return (await import('@/server/actions/ops')).opsAct('name_change_request', { requested_name: S(p.requested_name), reason: S(p.reason) });
      case 'identity': return (await import('@/server/actions/ops')).opsAct('profile_identity_save', { legal_name: S(p.legal_name), date_of_birth: S(p.date_of_birth), reason: S(p.reason) });
      case 'phone_code': return (await import('@/server/actions/phone-auth')).requestPhoneCode({ phone: S(p.phone), purpose: 'add' });
      case 'phone_verify': return (await import('@/server/actions/phone-auth')).verifyPhoneCode({ phone: S(p.phone), code: S(p.code), purpose: 'add' });
      case 'contact_phone': return (await import('@/server/actions/phone-auth')).saveContactPhone({ phone: S(p.phone) });
      case 'sign_in_with': return (await import('@/server/actions/phone-auth')).setSignInMethod(p.method === 'phone' ? 'phone' : 'email');
      case 'add_email': return (await import('@/server/actions/phone-auth')).saveAccountEmail(S(p.email));
      case 'channel': {
        const ch = p.channel === 'text' || p.channel === 'both' ? p.channel : 'email';
        return (await import('@/server/actions/notify-channel')).saveMyChannel(ch);
      }
    }
    return fail('invalid', 'Unknown action.', 400);
  },
  // the address lookup of the site's forms (/api/address), with the same query
  'account.address': async (c) => {
    const { GET } = await import('@/app/api/address/route');
    return ok(await (await GET(new Request(`https://local/api/address?${c.query.toString()}`, { headers: c.req.headers }))).json());
  },
  'account.addressPlace': async (c) => {
    const { GET } = await import('@/app/api/address/place/route');
    return ok(await (await GET(new Request(`https://local/api/address/place?${c.query.toString()}`, { headers: c.req.headers }))).json());
  },
  // ---------------------------------------------------------------- /account/rewards
  'account.rewards': async (c) => {
    const u = me(c);
    const [r, discounts, game] = await Promise.all([rpc('my_rewards', {}, asUser(u.id)),
      rpc('server_my_discounts' as never, { p_user: u.id } as never, SR).catch(() => []) as Promise<unknown>,
      import('@/server/rewards-game').then((m) => m.rewardsGameState(u.id, 'renter')).catch(() => null)]);
    return ok({ rewards: r, discounts: (Array.isArray(discounts) ? discounts : []) as unknown[], game });
  },
  'account.rewardsAct': async (c) => {
    const p = c.body.p;
    const a = await import('@/server/actions/rewards');
    switch (c.body.action) {
      case 'redeem': return a.redeemPoints(Number(p.points) || 0);
      case 'cancel_code': return a.cancelRewardCode(S(p.code));
      case 'google': return a.claimGoogleReview(S(p.number), S(p.name));
      case 'birthday': return a.saveBirthday(p.month ? Number(p.month) : null, p.day ? Number(p.day) : null, p.year ? Number(p.year) : null);
      case 'play': return (await import('@/server/actions/rewards-game')).rewardsGamePlay('renter');
      case 'follow': {
        // the site gives the points on this tap, then goes on to the page (app/account/rewards/follow)
        const { GET } = await import('@/app/account/rewards/follow/[platform]/route');
        const url = where(await GET(c.req, params({ platform: S(p.platform) })));
        return url ? ok({ url }) : fail('refused', 'Not done. Try again.');
      }
    }
    return fail('invalid', 'Unknown action.', 400);
  },
  // ---------------------------------------------------------------- Account > Notifications
  'account.notifications': async (c) => {
    const [{ myNotifications, myProfile }, { consentTexts }] = await Promise.all([import('@/server/portal/data'), import('@/server/booking-data')]);
    const [items, profile, t] = await Promise.all([myNotifications(me(c)), myProfile(me(c)), consentTexts()]);
    const u = profile.user as unknown as { marketing_on?: boolean | null; marketing_opt_in?: boolean | null } | null;
    return ok({ items: items as never, marketing: u?.marketing_on ?? !!u?.marketing_opt_in, marketing_text: t.marketing.text });
  },
  'account.marketing': async ({ body }) => (await import('@/server/actions/portal')).setMarketing(body.on),

  // ---------------------------------------------------------------- /pay/[token]
  'link.pay': async ({ params: q }) => {
    const [{ payLinkFacts, markPayLinkOpened, extendedHolds }, { cardPayments }, { cardOn, etransferParts }, { money }] = await Promise.all([import('@/server/paylink'),
      import('@/server/card-provider'), import('@/features/money/card-pay'), import('@/lib/format')]);
    const token = q.token!;
    const f = await payLinkFacts(token);
    if (f?.status === 'open') await markPayLinkOpened(token);
    if (!f || f.status !== 'open') return ok({ state: f?.status === 'paid' ? 'paid' as const : 'closed' as const });
    const base = { booking_number: f.booking_number, kind: f.kind, amount_cents: f.amount_cents, vehicle_name: f.vehicle_name, pickup_at: f.pickup_at, return_at: f.return_at };
    const card = await cardPayments();
    if (!cardOn(card)) {
      const dep = f.kind === 'hold' ? ((await rpc('server_booking_deposit_options', { p_booking: f.booking_id }, SR).catch(() => null)) as unknown as { offline_cents?: number; taken_cents?: number } | null) : null;
      const parts = etransferParts({ rental_cents: f.kind === 'charge' ? f.amount_cents : 0, rental_cash: false, deposit_method: 'e_transfer',
        deposit_cents: f.kind === 'hold' ? Math.max(0, (dep?.offline_cents ?? f.amount_cents) - (dep?.taken_cents ?? 0)) : 0 });
      return ok({ state: 'card_off' as const, ...base, e_transfer: { email: card?.e_transfer_email ?? null, booking_number: f.booking_number, rental: parts.rental, deposit: parts.deposit, total: parts.total,
        deposit_card_cents: f.kind === 'hold' ? f.amount_cents : 0, paused: !!card && !card.on, direct_deposit: card?.direct_deposit ?? null } });
    }
    const WHAT: Record<string, string> = { rental: 'the rental', fees: 'the fees', later: 'a charge on your booking', deposit: 'the refundable deposit', card: 'your card on file' };
    const m = money(f.amount_cents, { cents: true });
    const what = f.kind === 'hold'
      ? `A hold of ${m} for ${WHAT.deposit}. Nothing is charged now: the hold is released after the rental, unless a charge in your agreement applies. A hold lasts about ${f.hold_days} days${await extendedHolds() ? ', or up to about 30 days on most credit cards' : ''}.`
      : f.kind === 'setup' ? 'Your card is saved for the deposit and the later charges you agreed to in your rental agreement. Nothing is charged now.'
      : `${m} for ${f.reason ? f.reason.charAt(0).toLowerCase() + f.reason.slice(1) : WHAT[f.covers] ?? 'your booking'}.`;
    return ok({ state: 'open' as const, ...base, what });
  },
  // ---------------------------------------------------------------- /pay/invoice/[token]
  'link.invoice': async ({ params: q }) => {
    const [{ invoiceByToken }, { cardPaymentsOn }] = await Promise.all([import('@/server/general-invoice'), import('@/server/card-provider')]);
    const i = await invoiceByToken(q.token!);
    if (!i) return ok({ invoice: null });
    const off = i.deposit_cents ?? 0;
    return ok({ invoice: { number: i.invoice_number, to_name: i.to_name, due_on: i.due_on, lines: i.lines.map((l) => ({ text: `${l.description}${Number(l.quantity) !== 1 ? ` x ${l.quantity}` : ''}`, amount_cents: l.amount_cents })),
      subtotal_cents: i.subtotal_cents, hst_cents: i.hst_cents, total_cents: i.total_cents, deposit_cents: off, received_cents: Math.max(0, i.paid_cents - off), balance_cents: i.balance_cents,
      card: i.balance_cents > 0 && i.cards_on && await cardPaymentsOn(), etransfer: i.company?.etransfer ?? null, payee: i.company?.payee ?? '18122211 Canada Inc.' } });
  },
  // ---------------------------------------------------------------- /review/[token]
  'link.review': async ({ params: q }) => {
    const [s, h] = await Promise.all([getSettings(), UUID.test(q.token ?? '') ? rpc('server_review_helper', { p_token: q.token! }, { ...SR, skipViewAs: true }) : Promise.resolve({ ok: false })]);
    return ok({ ...(h as { ok: boolean }), brand: s.brand_name, public_email: s.public_email ?? null, phone_display: s.phone_display ?? null });
  },
  'link.reviewAct': async ({ params: q, body }) => (await import('@/server/actions/review-helper')).reviewHelperAct(q.token!, body.act),
  // ---------------------------------------------------------------- /returned/[token]
  'link.returned': async ({ params: q }) => {
    const [{ readClaim }, s] = await Promise.all([import('@/features/returns/server'), getSettings()]);
    const c = await readClaim(q.token!);
    return ok({ claim: c as never, phone_display: s.phone_display ?? null });
  },
  'link.returnedPhoto': async (c) => {
    const { POST } = await import('@/app/api/returned/[token]/photo/route');
    return passOn(await POST(await formOf(c.req), params({ token: c.params.token! })));
  },
  'link.returnedDash': async (c) => (await import('./dash')).dashRead(c.req, { token: c.params.token! }),
  'link.returnedTicket': async (c) => {
    const { POST } = await import('@/app/api/returned/[token]/ticket/route');
    return passOn(await POST(await formOf(c.req), params({ token: c.params.token! })));
  },
  'link.returnedSend': async (c) => {
    const { POST } = await import('@/app/api/returned/[token]/route');
    return passOn(await POST(jsonReq(c.req, c.body), params({ token: c.params.token! })));
  },
  // ---------------------------------------------------------------- /sign/agreement/[token]
  'link.version': async ({ params: q }) => {
    const token = q.token!;
    if (!/^[0-9a-f-]{36}$/.test(token)) return ok({ found: false });
    const l = (await rpc('server_agreement_version_link', { p_token: token }, SR).catch(() => null)) as unknown as {
      status: string; name: string; signed_at: string | null; booking: { id: string; booking_number: string; renter_user_id: string | null };
      version: { version_no: number; status: string; changes: Array<{ label: string; before: string; after: string }>; carmacars_sha256: string; blindspot_sha256: string | null } } | null;
    if (!l) return ok({ found: false });
    const open = l.status === 'waiting' && l.version.status === 'awaiting_signature';
    const [{ keyTerms, loadBundle }, { CONSENTS }, { SIGN_STATEMENT }] = await Promise.all([import('@/server/agreements/bundle'), import('@/features/agreement/extra'), import('@/features/agreement/model')]);
    const bundle = open && l.booking.renter_user_id ? await loadBundle(l.booking.id, l.booking.renter_user_id).catch(() => null) : null;
    return ok({ found: true, open, booking_number: l.booking.booking_number, name: l.name, status: l.status, signed_at: l.signed_at, version_no: l.version.version_no,
      changes: l.version.changes.map((x) => ({ label: x.label, before: x.before, after: x.after })), carmacars_sha256: l.version.carmacars_sha256, blindspot_sha256: l.version.blindspot_sha256,
      terms: (bundle ? keyTerms(bundle) : []).map((t) => ({ code: t.code, title: t.title, text: t.text })), consents: { ...CONSENTS }, statement: SIGN_STATEMENT });
  },
  'link.versionSign': async ({ params: q, body }) => (await import('@/server/actions/agreements')).signVersion(q.token!, { session: body.session, method: body.method, drawnPath: body.drawnPath,
    typedName: body.typedName, carmacarsSha: body.carmacarsSha, blindspotSha: body.blindspotSha ?? null }),
  // ---------------------------------------------------------------- /sign/document/[token] (REQ-1339)
  'link.pdfSign': async ({ params: q }) => {
    const [{ parseLayout }, { PDF_SIGN_CONSENT, textPlaces }, { requestMeta }] = await Promise.all([import('@/features/company-documents/pdf-layout'), import('@/features/pdf-sign/model'), import('@/server/request')]);
    const l = (await rpc('server_pdf_sign_open', { p_token: q.token!, p_ip: (await requestMeta()).ip ?? '' }, SR).catch(() => null)) as unknown as import('@/features/pdf-sign/model').SignLink | null;
    return ok(l ? { found: true, title: l.title, sender: l.sender, name: l.name, expires_at: l.expires_at, consent: PDF_SIGN_CONSENT, texts: textPlaces(parseLayout(l.layout)) } : { found: false });
  },
  'link.pdfSignSign': async ({ params: q, body }) => (await import('@/server/actions/pdf-sign')).pdfSignSign(q.token!, { typedName: body.typedName, drawn: body.drawn, agreed: body.agreed === 'yes', answers: (body.answers ?? {}) as Record<string, string> }),
  // ---------------------------------------------------------------- /sign/driver/[token]
  'link.driver': async ({ params: q }) => {
    const token = q.token!;
    const { readToken } = await import('@/server/links');
    const t = await readToken<{ s: string; v?: number }>('driver-sign', token);
    if (!t || (await rpc('server_driver_link_valid', { p_signer: t.s, p_version: t.v ?? 1 }, SR)) !== true) return ok({ valid: false });
    const s = (await rpc('driver_signing', { p_signer: t.s }, SR)) as unknown as { signer_name: string; signed_at: string | null; signer_role: string; agreement_status: string; booking_id: string;
      booking_number: string; booking_status: string; document_sha256: string } | null;
    if (!s || s.signer_role !== 'additional_driver') return fail('not_found', 'Not found.', 404);
    const [{ blocksFor, unsignedBundle }, { keyTerms, loadBundle }, { consents }, { CONSENTS }] = await Promise.all([import('@/server/portal/agreement'), import('@/server/agreements/bundle'),
      import('@/features/agreement/model'), import('@/features/agreement/extra')]);
    const renter = (await rpc('server_booking_payment_facts', { p_booking: s.booking_id }, SR)) as unknown as { renter_user_id: string };
    const bundle = unsignedBundle(await loadBundle(s.booking_id, renter.renter_user_id));
    const lic = await rpc('server_driver_licence_state', { p_signer: t.s }, SR).catch(() => null);
    return ok({ valid: true, booking_number: s.booking_number, signer_name: s.signer_name, signed_at: s.signed_at, open: s.agreement_status !== 'voided' && ['pending_payment', 'confirmed'].includes(s.booking_status),
      sha: s.document_sha256, blocks: blocksFor(bundle.f, undefined, bundle) as never, statements: consents().filter((x) => x.n <= 3).map((x) => ({ code: x.code, n: x.n, title: x.title, text: x.text })),
      terms: keyTerms(bundle).map((x) => ({ code: x.code, title: x.title, text: x.text })), consents: { ...CONSENTS }, licence: lic as never });
  },
  'link.driverSign': async ({ params: q, body }) => (await import('@/server/actions/portal')).signAsDriver(q.token!, { consents: body.consents, sha: body.sha, session: body.session,
    drawnPath: body.drawnPath, typedName: body.typedName } as never),
  'link.driverLicence': async ({ params: q, body }) => (await import('@/server/actions/driver-licence')).driverLicenceSave(q.token!, body),
  'link.driverPhoto': async (c) => (await import('@/server/actions/driver-licence')).driverLicenceUpload(c.params.token!, await c.req.formData()),
  'link.driverCheck': async ({ params: q, body }) => (await import('@/server/actions/driver-licence')).driverLicenceCheck(q.token!, body.check),
  // ---------------------------------------------------------------- /sign/owner/[token]
  'link.owner': async ({ params: q }) => {
    const token = q.token!;
    type Facts = { cosigner: { name: string; status: string }; owner: { id: string; legal_name: string; user_id: string | null }; documents: Array<{ key: 'enrollment' | 'title_holding' | 'additional' }>;
      waiting_for: string[]; owner_signed: boolean };
    const f = /^[0-9a-f]{64}$/.test(token) ? ((await rpc('server_owner_cosigner_facts', { p_token: token }, SR)) as unknown as Facts | null) : null;
    if (!f) return ok({ valid: false });
    const [{ CONFIRMATIONS, confirmationsOf, documentBlocks, OWNER_SIGN_STATEMENT, titleOf }, { ownerAgreementFacts }, { DOC_TERMS, DOC_CONSENTS }] = await Promise.all([
      import('@/features/owner-agreement/model'), import('@/server/owner/agreements'), import('@/features/signing/terms')]);
    const facts = f.owner.user_id && f.documents.length ? await ownerAgreementFacts(f.owner.id, f.owner.user_id) : null;
    const docs = facts ? f.documents.map((d) => ({ key: d.key, title: titleOf(facts, d.key), blocks: documentBlocks(facts, d.key) as never })) : [];
    const enrollment = f.documents.some((d) => d.key === 'enrollment');
    return ok({ valid: true, legal_name: f.owner.legal_name, signer_name: f.cosigner.name, status: f.cosigner.status, docs,
      statements: [{ code: 'statement', text: OWNER_SIGN_STATEMENT }, ...(enrollment ? (facts ? confirmationsOf(facts) : CONFIRMATIONS).map((x) => ({ code: x.code, text: x.text })) : [])],
      terms: DOC_TERMS.map((x) => ({ code: x.code, title: x.title, text: x.text })), consents: { ...DOC_CONSENTS },
      consent: `By pressing Sign you sign ${docs.length > 1 ? `these ${docs.length} documents` : 'this document'} electronically, with the same effect as signing on paper. We record the time, your IP address and device.${f.waiting_for.length || !f.owner_signed ? ' The agreements take effect when every Owner has signed.' : ' You are the last Owner to sign: CarmaCars countersigns at the same moment.'}`,
      button: docs.length > 1 ? `Sign all ${docs.length}` : 'Sign' });
  },
  'link.ownerSign': async ({ params: q, body }) => {
    const token = q.token!;
    const r = await ACCOUNT_HANDLERS['link.owner']({ params: q } as never) as { ok: boolean; data?: { statements?: Array<{ code: string }>; signer_name?: string } };
    const statements = (r.data?.statements ?? []).map((x) => x.code);
    const [{ signAsCosigner }, { initialsOf }] = await Promise.all([import('@/server/actions/cosign'), import('@/features/signing/initials')]);
    return signAsCosigner(token, { method: body.method, typedName: body.method === 'typed' ? body.typedName : undefined, initials: initialsOf(r.data?.signer_name ?? ''), statements,
      secondsToSign: body.secondsToSign, esign: { session: body.session, method: body.method, drawnPath: body.drawnPath, typedName: body.typedName } });
  },
  // the signing steps of a link (version, additional driver, another Owner): the site's own e-sign actions
  'link.esign': async ({ body }) => {
    const e = await import('@/server/actions/esign');
    const ctx = body.kind === 'version' ? { kind: 'version' as const, token: body.token, inPerson: false } : body.kind === 'driver' ? { kind: 'driver' as const, token: body.token } : { kind: 'cosigner' as const, token: body.token };
    if (body.op === 'start') return e.esignStart(ctx);
    if (!body.session) return fail('invalid', 'The signing has ended. Start again.');
    if (body.op === 'send_code') return e.esignSendCode(ctx, body.session, body.channel ?? 'sms');
    if (body.op === 'check_code') return e.esignCheckCode(ctx, body.session, body.code ?? '');
    if (!body.step) return fail('invalid', 'Nothing to record.');
    return e.esignStep(ctx, body.session, body.step as never);
  },
  // ---------------------------------------------------------------- /gift-cards/card/[token]
  'link.giftCard': async ({ params: q }) => {
    const g = /^[0-9a-f]{64}$/.test(q.token ?? '') ? await rpc('server_gift_card_view', { p_token: q.token! }, SR).catch(() => null) : null;
    return g ? ok(g as never) : fail('not_found', 'This gift card link is not valid.', 404);
  },
  // ---------------------------------------------------------------- /meet/[token]
  'link.meet': async ({ params: q }) => {
    const peek = /^[0-9a-f]{64}$/.test(q.token ?? '') ? await rpc('server_meeting_link_peek', { p_token: q.token! }, SR) : { state: 'not_found' };
    const { mediaConfig } = await import('@/server/calls');
    return ok({ ...(peek as { state: 'not_found' }), media: mediaConfig().provider !== 'off' });
  },
  'link.meetAct': async (c) => {
    const { POST } = await import('@/app/api/meet/route');
    const j = (await (await POST(jsonReq(c.req, { token: c.params.token, ...c.body }))).json().catch(() => ({ ok: false, error: 'error' }))) as { ok?: boolean; error?: string };
    return ok({ ok: !!j.ok, error: j.error });
  },
  // ---------------------------------------------------------------- /unsubscribe
  'link.unsubscribe': async ({ params: q }) => {
    const [s, info] = await Promise.all([getSettings(), UUID.test(q.token ?? '') ? rpc('server_unsubscribe_info', { p_token: q.token! }, SR)
      : Promise.resolve({ valid: false, masked_email: null, already_unsubscribed: false })]);
    return ok({ ...(info as { valid: boolean; masked_email: string | null; already_unsubscribed: boolean }), brand: s.brand_name, public_email: s.public_email ?? null });
  },
  // the site's button runs server_unsubscribe and then redirects to the done page; a redirect cannot answer the app, so
  // the same call is made here and the screen shows the done words
  'link.unsubscribeDo': async ({ params: q }) => {
    if (!UUID.test(q.token ?? '')) return fail('not_found', 'This link does not work.', 404);
    await rpc('server_unsubscribe', { p_token: q.token! }, SR);
    return ok({});
  },
  // ---------------------------------------------------------------- /partners/portal/[id]/[key]
  // the same reads as the web page, after the same check of the link (loadPortal); the bank account comes as its last 4 digits only
  'link.partner': async ({ params: q }) => {
    const id = q.id!;
    const { loadPortal, partnerLink } = await import('@/server/referral/portal');
    const d = await loadPortal(id, q.key!);
    if (!d) return fail('not_found', 'This link is no longer valid. Ask CarmaCars for a new one.', 404);
    const SRV = { ...SR, skipViewAs: true };
    const [invoices, notify, bank, contact, s] = await Promise.all([
      rpc('server_partner_invoices_of' as never, { p_partner: id } as never, SRV).catch(() => null),
      rpc('server_partner_notify_prefs' as never, { p_partner: id } as never, SRV).catch(() => null),
      rpc('server_partner_bank_of' as never, { p_partner: id } as never, SRV).catch(() => null),
      rpc('server_partner_contact_of' as never, { p_partner: id } as never, SRV).catch(() => null),
      getSettings()]);
    const { business_name, kind, status, referral_code, rate_text } = d.partner;
    return ok({ partner: { business_name, kind, status, referral_code, rate_text }, totals: d.totals, rows: d.rows, link: partnerLink(referral_code), site: s.site_url,
      invoices: ((invoices as unknown) ?? []) as never, notify: (notify as unknown) ?? null, bank: ((bank as unknown) ?? { current: null, pending: null }) as never,
      contact: ((contact as unknown) ?? { contact_name: null, phone: null, email: null, pending_email: null }) as never });
  },
  'link.partnerNotify': async ({ params: q, body }) => (await import('@/server/actions/notify-prefs')).savePartnerNotifyPref(q.id!, q.key!, body as never),
  'link.partnerBank': async ({ params: q, body }) => (await import('@/server/actions/partner-bank')).savePartnerBank(q.id!, q.key!, body),
  'link.partnerContact': async ({ params: q, body }) => (await import('@/server/actions/partner-contact')).savePartnerContact(q.id!, q.key!, body)
};
