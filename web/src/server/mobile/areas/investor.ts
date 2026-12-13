import 'server-only';
import { INVESTOR } from '@/features/mobile-api/routes/investor';
import { door, rolesOf } from '@/server/door';
import { siteUrl } from '@/lib/site';
import { torontoToday } from '@/lib/dates';
import type { AreaHandlers, Ctx } from '../routes';
import type { RouteId } from '@/features/mobile-api/contract';
import { fail, me, ok } from '../util';

// Handlers for the routes in src/features/mobile-api/routes/investor.ts (REQ-844 slice 4). Each is a thin call to the server
// action or read the website's page already uses; nothing here decides who may do what.
const NOT_INVESTOR = () => fail('not_investor', 'No investments for this account.', 403);
const UUID = /^[0-9a-f-]{36}$/;
type Who = { user: Ctx<RouteId>['user'] };
const rolesFor = (c: Who) => rolesOf(c.user!.id);
/** The website's investor pages: requireInvestor (an investor) or, for the deck and Updates, an investor or an Admin. */
async function investor(c: Who, admins = false): Promise<{ id: string; email: string; admin: boolean; investor: boolean } | null> {
  const u = c.user!;
  const r = await rolesFor(c);
  return r.investor || (admins && r.admin) ? { id: u.id, email: u.email, admin: r.admin, investor: r.investor } : null;
}
/** What's new for investors (features/investor/WhatsNewFeed.tsx reads the same), with the date in words. */
async function whatsNew(limit?: number) {
  const [{ feedFor, prettyDate }, { WN_DATA }, { investorFeed }] = await Promise.all([import('@/lib/whats-new'), import('@/server/whats-new'), import('@/features/investor/updates')]);
  return investorFeed(feedFor(WN_DATA, 'investor')).slice(0, limit).map((f) => ({ ...f, pretty: prettyDate(f.date) }));
}
/** The open documents among the ones the app shows, as the signing session takes them (features/manual/SignPages.tsx). */
async function signDocs(userId: string, ids: string[]) {
  const { signPackage } = await import('@/features/manual/SignPages');
  const { open } = await signPackage(userId);
  return open.filter((f) => ids.includes(f.id));
}
/** A site route that answers with a redirect to the file (a five-minute signed link): its address. */
async function located(res: Response) {
  const to = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
  if (!to) return fail('not_found', 'This file was not found.', 404);
  return ok({ url: to.startsWith('/') ? `${siteUrl()}${to}` : to });
}
const GENERATED = /^\/files\/(investor_statement|investor_year)\/([0-9a-f-]{36}(?::[0-9]{4})?)$|^\/investor\/statements\/year\/(20\d\d)(\?format=csv)?$|^\/investor\/model\/(excel|pdf)(\?reinvest=[01])?$/;

export const INVESTOR_H: AreaHandlers<keyof typeof INVESTOR> = {
  // /investor (app/investor/page.tsx): the home's reads, as the page makes them
  'investor.home': async (c) => {
    const u = await investor(c);
    if (!u) return NOT_INVESTOR();
    const { signCount } = await import('@/features/manual/SignPages');
    const [home, rows, deck, toSign, traction, blended, feed] = await Promise.all([door(u.id, 'investor_read', 'home'), door<unknown[]>(u.id, 'investor_read', 'statements').catch(() => []),
      door<{ visible: boolean }>(u.id, 'investor_read', 'deck_visible').then((r) => r.visible).catch(() => false), signCount(u.id),
      door(u.id, 'investor_read', 'deck_traction').catch(() => null), door<unknown[]>(u.id, 'investor_read', 'investment_schedules').catch(() => []), whatsNew(3)]);
    return ok({ home, rows, deck, toSign, traction, blended, feed, today: torontoToday() });
  },
  // the visitor pulse of every portal's home (app/api/pulse)
  'investor.pulse': async () => {
    const r = await (await import('@/app/api/pulse/route')).GET();
    const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    return r.ok ? ok(j) : fail('refused', String(j.error ?? 'The visitors could not be read.'), r.status);
  },
  // Documents > Statements (app/investor/documents/StatementsTab.tsx)
  'investor.statements': async (c) => {
    const u = await investor(c);
    if (!u) return NOT_INVESTOR();
    const [rows, home] = await Promise.all([door<unknown[]>(u.id, 'investor_read', 'statements'), door<{ investor: { id: string } }>(u.id, 'investor_read', 'home')]);
    const years = await door<unknown[]>(u.id, 'ops_read', 'files', { for: 'investor', id: home.investor.id });
    return ok({ rows, years });
  },
  // /investor/statements/[id]: another investor's statement reads as not found
  'investor.statement': async (c) => {
    const u = await investor(c);
    if (!u) return NOT_INVESTOR();
    const s = UUID.test(c.params.id!) ? await door<unknown>(u.id, 'investor_read', 'statement', { id: c.params.id }).catch(() => null) : null;
    return s ? ok(s) : fail('not_found', 'This statement was not found.', 404);
  },
  // Documents > Your files (FilesTab.tsx) and Business documents (LibraryTab.tsx)
  'investor.files': async (c) => {
    const u = await investor(c);
    if (!u) return NOT_INVESTOR();
    return ok(await door<unknown[]>(u.id, 'investor_read', 'documents').catch(() => []));
  },
  'investor.library': async (c) => {
    const u = await investor(c);
    if (!u) return NOT_INVESTOR();
    const { shownKinds, versionLine, itemHref } = await import('@/features/app-words/investor-library');
    const lib = await door<import('@/features/app-words/investor-library').Library>(u.id, 'investor_read', 'library').catch(() => null);
    return ok(shownKinds(lib).map((k) => ({ ...k, items: k.items.map((i) => ({ ...i, href: itemHref(i), version_line: versionLine(i) })) })));
  },
  // /investor/deck: investors while the Admin shows it, Admins always
  'investor.deck': async (c) => {
    const u = await investor(c, true);
    if (!u) return NOT_INVESTOR();
    const { PER_CAR } = await import('@/features/app-words/investor-pitch');
    const shown = u.admin ? true : await door<{ visible: boolean }>(u.id, 'investor_read', 'deck_visible').then((r) => r.visible).catch(() => false);
    if (!shown) return ok({ shown: false, multiplier: PER_CAR.multiplier, search: null, traction: null, video: null, today: torontoToday() });
    const call = u.investor ? 'investor_read' : 'admin_read';
    const mult = await door<{ settings: { deck_multiplier: number | string } }>(u.id, call, u.investor ? 'deck' : 'investor_deck').then((f) => Number(f.settings.deck_multiplier)).catch(() => PER_CAR.multiplier);
    const { deckVideo } = await import('@/server/deck-video');
    const [search, traction, video] = await Promise.all([door(u.id, call, 'deck_search').catch(() => null), door(u.id, call, 'deck_traction').catch(() => null), deckVideo()]);
    return ok({ shown: true, multiplier: mult > 0 ? mult : PER_CAR.multiplier, search, traction, video, today: torontoToday() });
  },
  // /investor/model (?reinvest=1 or 0): the same load as the page; the calculators run on the phone with the same functions
  'investor.model': async (c) => {
    const u = await investor(c);
    if (!u) return NOT_INVESTOR();
    const r = c.query.get('reinvest');
    const m = await (await import('@/server/investor-model')).loadInvestorModel(u.id, r === '1' ? true : r === '0' ? false : undefined);
    return ok({ terms: m.terms, mine: m.mine, calc: m.calc });
  },
  // /investor/profile: contact details, your profile, sign-in settings, the notice channel (as owner.account), the notices' choices, two-step sign-in
  'investor.profile': async (c) => {
    const u = await investor(c);
    if (!u) return NOT_INVESTOR();
    const [{ auth }, { signInState, notifyReach }, { selfProfile }] = await Promise.all([import('@/lib/auth'), import('@/server/sign-in-settings'), import('@/server/self-profile')]);
    const [home, factors, self, sign_in, reach] = await Promise.all([door(u.id, 'investor_read', 'home'), (await auth()).mfaFactors().catch(() => [] as Array<{ verified: boolean }>),
      selfProfile(u.id), signInState(u.id), notifyReach(u.id)]);
    return ok({ home, two_step: (factors as Array<{ verified: boolean }>).some((f) => f.verified), self, sign_in, reach });
  },
  'investor.request': async ({ body }) => (await import('@/server/actions/investor')).investorRequest(body.action, body.p),
  // /investor/guide: the published guide, each section as blocks the app draws (features/app-words/investor-guide.ts)
  'investor.guide': async (c) => {
    const u = await investor(c);
    if (!u) return NOT_INVESTOR();
    const [{ guideFor }, { getSettings }, { guideBlocks, plain }] = await Promise.all([import('@/server/guides'), import('@/lib/site'), import('@/features/app-words/investor-guide')]);
    const [g, s] = await Promise.all([guideFor({ id: u.id, email: u.email }, 'investor'), getSettings()]);
    return ok({ title: g.title, promise: g.promise, signin_url: g.signin_url, lands_on: g.lands_on, version: g.version, published_at: g.published_at, pdf: !!g.pdf,
      sections: g.sections.map((x) => ({ id: x.id, kind: x.kind, title: plain(x.title), blocks: guideBlocks(x.html) })),
      contact: { email: s.public_email ?? null, phone: s.phone_display ?? null, tel: s.phone ?? s.phone_display ?? null } });
  },
  // /investor/updates: investors, and Admins previewing
  'investor.updates': async (c) => {
    const u = await investor(c, true);
    if (!u) return NOT_INVESTOR();
    const data = (await import('@/features/investor/updates-data.json')).default;
    return ok({ feed: await whatsNew(), updates: data, preview: !u.investor });
  },
  // Documents to sign (features/manual/SignPages.tsx): the package, one document, the steps and the signature; with
  // the words of the key terms and consents the signing steps ask for (features/signing/terms.ts)
  'investor.signList': async (c) => {
    const u = await investor(c);
    if (!u) return NOT_INVESTOR();
    const [{ signPackage }, { safeSummary }, { DOC_TERMS, DOC_CONSENTS }] = await Promise.all([import('@/features/manual/SignPages'), import('@/features/person-agreements/model'), import('@/features/signing/terms')]);
    const { open, signed } = await signPackage(u.id);
    const summary = safeSummary(open.flatMap((f) => (f.extra?.summary ?? []).map((row) => ({ ...row, label: open.length > 1 ? `${f.title}: ${row.label}` : row.label }))));
    return ok({ open, signed, summary, terms: DOC_TERMS, consents: DOC_CONSENTS });
  },
  'investor.signOne': async (c) => {
    const u = await investor(c);
    if (!u) return NOT_INVESTOR();
    const [{ signFacts }, { safeSummary }, { DOC_TERMS, DOC_CONSENTS }] = await Promise.all([import('@/features/manual/SignPages'), import('@/features/person-agreements/model'), import('@/features/signing/terms')]);
    const f = await signFacts(u.id, c.params.id!);
    return f ? ok({ ...f, summary: safeSummary(f.extra?.summary ?? []), terms: DOC_TERMS, consents: DOC_CONSENTS }) : fail('not_found', 'This document was not found.', 404);
  },
  'investor.esign': async (c) => {
    const { body } = c;
    const docs = await signDocs(me(c).id, body.ids);
    if (!docs.length) return fail('refused', 'Nothing is waiting for your signature.');
    const e = await import('@/server/actions/esign');
    const ctx = { kind: 'documents' as const, role: 'investor' as const, docs: docs.map((x) => ({ kind: 'request' as const, ref: x.id, sha: x.document_sha256, title: x.title })) };
    if (body.op === 'start') return e.esignStart(ctx);
    if (!body.session) return fail('invalid', 'The signing has ended. Start again.');
    if (body.op === 'saved') return e.esignSaved(ctx, body.session);
    if (body.op === 'send_code') return e.esignSendCode(ctx, body.session, body.channel ?? 'sms');
    if (body.op === 'check_code') return e.esignCheckCode(ctx, body.session, body.code ?? '');
    if (body.op === 'use_saved') return e.esignUseSaved(ctx, body.session, body.part ?? 'signature');
    if (!body.step) return fail('invalid', 'Nothing to record.');
    return e.esignStep(ctx, body.session, body.step as never);
  },
  'investor.sign': async (c) => {
    const { body } = c;
    const docs = await signDocs(me(c).id, body.ids);
    const { signPortalPackage } = await import('@/server/actions/signing');
    const method = body.drawnPath ? 'drawn' as const : 'typed' as const;
    return signPortalPackage({ requests: docs.map((x) => ({ id: x.id, sha: x.document_sha256, title: x.title, doc_type: x.doc_type })), portal: 'investor', next: '/investor/sign' },
      { method, typedName: method === 'typed' ? body.typedName : undefined, initials: body.initials, statements: docs.some((x) => x.doc_type === 'investment_agreement') ? ['schedule_c'] : [],
        legalAdvice: body.legalAdvice, adviser: body.adviser, secondsToSign: body.secondsToSign,
        esign: { session: body.session, method, drawnPath: body.drawnPath, typedName: body.typedName } });
  },
  // a download: the site's own route answers with a signed link (stored files), or a five-minute link to the file made
  // for this investor (investor.file below)
  'investor.fileLink': async (c) => {
    const u = me(c);
    const path = c.body.path;
    const req = new Request(`${siteUrl()}${path}`, { headers: c.req.headers });
    let m: RegExpExecArray | null;
    if ((m = /^\/investor\/documents\/([0-9a-f-]{36})$/.exec(path))) return located(await (await import('@/app/investor/documents/[id]/route')).GET(req, { params: Promise.resolve({ id: m[1]! }) }));
    if ((m = /^\/investor\/documents\/library\/([0-9a-f-]{36})$/.exec(path))) return located(await (await import('@/app/investor/documents/library/[id]/route')).GET(req, { params: Promise.resolve({ id: m[1]! }) }));
    if ((m = /^\/sign-document\/([0-9a-f-]{36})$/.exec(path))) return located(await (await import('@/app/sign-document/[id]/route')).GET(req, { params: Promise.resolve({ id: m[1]! }) }));
    if (path === '/guide-pdf/investor') return located(await (await import('@/app/guide-pdf/[portal]/route')).GET(req, { params: Promise.resolve({ portal: 'investor' }) }));
    if (!(m = GENERATED.exec(path))) return fail('not_found', 'This file was not found.', 404);
    if (m[1]) { const { mayDownload } = await import('@/server/files'); if (!(await mayDownload(u.id, m[1] as never, m[2]!))) return fail('not_found', 'This file was not found.', 404); }
    else if (!(await rolesFor(c)).investor) return NOT_INVESTOR();
    const { signToken } = await import('@/server/links');
    return ok({ url: `${siteUrl()}/api/m/v1/investor/file?t=${encodeURIComponent(await signToken('investor-file', { u: u.id, a: u.aal, p: path }, 300))}` });
  },
  'investor.file': async (c) => {
    const { readToken } = await import('@/server/links');
    const t = await readToken<{ u: string; a: 'aal1' | 'aal2'; p: string }>('investor-file', c.query.get('t'));
    const m = t ? GENERATED.exec(t.p) : null;
    if (!t || !m) return new Response('This link has expired. Open the file again in the app.', { status: 404, headers: { 'cache-control': 'no-store' } });
    if (m[1]) {
      const f = await import('@/server/files');
      const out = (await f.mayDownload(t.u, m[1] as never, m[2]!)) ? await f.generatedFile(m[1] as never, m[2]!, t.u) : null;
      return out ? f.fileResponse(out) : new Response('Not found', { status: 404 });
    }
    if (!(await rolesOf(t.u)).investor) return new Response('Not found', { status: 404 });
    const files = await import('@/server/investor-files');
    if (m[3]) return files.statementsYear(t.u, m[3], !!m[4], t.a);
    const reinvest = m[6] ? m[6].slice(-1) : null;
    return m[5] === 'excel' ? files.modelExcel(t.u, reinvest, t.a) : files.modelPdf(t.u, reinvest, t.a);
  }
};
