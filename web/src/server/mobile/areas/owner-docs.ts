import 'server-only';
import { rpc } from '@/lib/db/repo';
import { money, pct } from '@/lib/format';
import type { OWNER_DOCS } from '@/features/mobile-api/routes/owner-docs';
import type { EsignContext, EsignDoc } from '@/features/signing/types';
import type { PackageInput } from '@/features/signing/PackageSignForm';
import type { WitnessSignInput } from '@/features/owner/witness-sign';
import type { WForm } from '@/features/owner/WitnessedForms';
import type { SignForm } from '@/features/onboarding/GovFormSign';
import type { Official } from '@/features/official-forms/OfficialForm';
import type { EsignReady } from '@/features/signing/types';
import type { OwnerPackageSpec } from '@/server/actions/signing';
import { GOV_SIGN, inPackageOf, kindWord, ownerRows, partnerRows, SCHEDULE, SCREEN_FORM, SIGN, signItems, PARTNER, REFERRAL, type ChecklistItem } from '@/features/app-words/owner-docs';
import type { AreaHandlers, Ctx } from '../routes';
import { fail, me, ok, SR } from '../util';

// Handlers for the routes in src/features/mobile-api/routes/owner-docs.ts (REQ-844 slice 4). Each is a thin call to the server
// action or read the website's page already uses; nothing here decides who may do what. The reads give what the page
// renders (its blocks, its lists, the signing it offers), so the app draws the same page.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
type Any = Ctx<keyof typeof OWNER_DOCS>;
const notFound = () => fail('not_found', 'This page could not be found.', 404);

/** The signed-in owner and their home, as requireOwner gives the page. */
async function owner(c: Any) {
  const u = me(c);
  const user = { id: u.id, email: u.email };
  const home = await (await import('@/server/owner/data')).ownerHome(user as never);
  return home ? { user, home } : null;
}
const notOwner = () => fail('not_owner', 'This account is not an owner account.', 403);
const viewing = async () => !!(await (await import('@/server/view-as')).viewAs());

/** What a signing offers the app: the documents the session covers, the key terms and consents, the words of the button. */
async function signBox(o: { docs: EsignDoc[]; role: 'owner' | 'partner'; signer: string; docsLabel: string; consent: string; button: string; statements?: Array<{ code: string; title?: string; text: string }>; terms?: unknown[] }) {
  const { DOC_TERMS, DOC_CONSENTS } = await import('@/features/signing/terms');
  const terms = (o.terms ?? DOC_TERMS) as Array<{ code: string }>;
  return { ...o, terms, consents: DOC_CONSENTS, plain: (o.statements ?? []).filter((s) => !terms.some((t) => t.code === s.code)), statements: (o.statements ?? []).map((s) => s.code) };
}

export const OWNER_DOCS_H: AreaHandlers<keyof typeof OWNER_DOCS> = {
  // ---------------------------------------------------------------- /owner/documents
  'owner.documents': async (c) => {
    const o = await owner(c);
    if (!o) return notOwner();
    const { user, home } = o;
    const d = await import('@/server/owner/data');
    const [{ readableMissing }, { needsSignature, signBadge }, { door, sessionAal }] = await Promise.all([import('@/features/onboarding/missing'), import('@/features/onboarding/sign-state'), import('@/server/door')]);
    const [docs, forms, witnessed, screen] = await Promise.all([d.ownerDocuments(user as never), d.ownerForms(user as never),
      rpc('owner_witnessed_forms', { p_by: user.id }, SR).then((x) => (x ?? []) as unknown as WForm[]).catch(() => [] as WForm[]),
      rpc('owner_screen_forms', { p_by: user.id }, SR).then((x) => (x ?? []) as unknown as Array<{ code: string; title: string; status: string; method: string | null; signed_at: string | null; document_id: string | null }>).catch(() => [])]);
    const gov = await door<{ cars: Array<{ vehicle_id: string; forms: Array<{ id: string; sign_state?: string | null; signable?: boolean }> }> }>(user.id, 'ops_read', 'government_forms', { owner_id: home.owner.id }, await sessionAal()).catch(() => null);
    const signOf = new Map<string, { state: string | null; signable: boolean; car: string }>();
    for (const car of gov?.cars ?? []) for (const f of car.forms) signOf.set(f.id, { state: f.sign_state ?? null, signable: f.signable ?? true, car: car.vehicle_id });
    const name = (id: string | null) => home.vehicles.find((v) => v.vehicle_id === id)?.name ?? null;
    return ok({
      partner: home.kind === 'partner', signing_needed: home.signing.needed,
      pending: home.kind !== 'partner' && home.vehicles.some((v) => v.onboarding_status === 'intake'),
      screen, witnessed,
      docs: docs.map((x) => ({ id: x.id, title: x.title ?? kindWord(x.kind), kind: kindWord(x.kind), vehicle: name(x.vehicle_id), created_at: x.created_at })),
      forms: forms.map((f) => {
        const g = signOf.get(f.id);
        const b = g ? signBadge(g.state as never, g.signable) : null;
        return { id: f.id, form_code: f.form_code, official: !!f.official, status: f.status, has_pdf: f.has_pdf, vehicle_name: f.vehicle_name, generated_at: f.generated_at, missing: readableMissing(f.missing),
          sign: b && g ? { text: b.text, state: g.state, car: g.car, needed: needsSignature(g.state as never, g.signable) } : null };
      })
    });
  },
  // the file of a document: the same 5-minute signed link as the website's /owner/documents/[id]
  'owner.docFile': async (c) => {
    const id = c.params.id ?? '';
    if (!UUID.test(id)) return notFound();
    const d = (await rpc('owner_portal_document', { p_by: me(c).id, p_document: id }, SR).catch(() => null)) as unknown as { bucket: string; path: string; title: string | null } | null;
    if (!d) return notFound();
    const [{ storage }, { env }] = await Promise.all([import('@/integrations/storage'), import('@/lib/env')]);
    const ext = d.path.split('.').pop() ?? 'pdf';
    const url = await (await storage()).signedDownloadUrl(d.bucket as never, d.path, 300, `${(d.title ?? 'document').replace(/[^\w.-]+/g, '-')}.${ext}`);
    return ok({ url: url.startsWith('/') ? `${env().NEXT_PUBLIC_APP_URL.replace(/\/$/, '')}${url}` : url });
  },

  // ---------------------------------------------------------------- /owner/sign
  'owner.signPage': async (c) => {
    const o = await owner(c);
    if (!o) return notOwner();
    try { return ok(await signPage(o.user, o.home)); } catch (e) { console.error('mobile owner sign page', e); return fail('trouble', SIGN.troubleBody, 500); }
  },
  'owner.govForms': async (c) => {
    const vehicle = c.params.vehicle ?? '';
    if (!UUID.test(vehicle)) return notFound();
    const data = (await rpc('owner_gov_forms_to_sign', { p_by: me(c).id, p: { vehicle_id: vehicle } } as never, SR).catch(() => null)) as unknown as { vehicle_id: string; vehicle_name: string; plate: string | null; signer_name: string; due: boolean; forms: SignForm[] } | null;
    if (!data) return notFound();
    const [{ needsSignature, signBadge, signSummary }, { readableMissing }] = await Promise.all([import('@/features/onboarding/sign-state'), import('@/features/onboarding/missing')]);
    const nameOf = (f: SignForm) => `${f.form_code}${f.title ? `: ${f.title.replace(f.form_code, '').replace(/^[\s:,-]+/, '')}` : ''}`;
    const todo = data.forms.filter((f) => needsSignature(f.state, f.signable));
    const titles = todo.map(nameOf);
    return ok({
      vehicle_name: data.vehicle_name, plate: data.plate, due: data.due,
      summary: signSummary(data.forms.map((f) => ({ sign_state: f.state, signable: f.signable })), 'owner'),
      forms: data.forms.map((f) => ({ fill: f.fill, form_code: f.form_code, name: nameOf(f), official: f.official, state: f.state, signable: f.signable, signed_at: f.signed_at, badge: signBadge(f.state, f.signable),
        needed: needsSignature(f.state, f.signable), missing: readableMissing(f.missing), data_sheet: f.data_sheet })),
      specs: todo.map((f, i) => ({ fill: f.fill, sha: f.sha256, title: titles[i]! })),
      sign: todo.length ? await signBox({ docs: todo.map((f, i) => ({ kind: 'govform' as const, ref: f.fill, sha: f.sha256, title: titles[i]! })), role: 'owner', signer: data.signer_name,
        docsLabel: todo.length > 1 ? `these ${todo.length} documents` : 'the document', consent: GOV_SIGN.consent(titles), button: GOV_SIGN.button(todo.length) }) : null
    });
  },
  'owner.scheduleChange': async (c) => {
    const id = c.params.id ?? '';
    if (!/^[0-9a-f-]{36}$/.test(id)) return notFound();
    type T = { insurance_fee_cents: number; tracker_fee_cents: number; revenue_share_bps: number };
    const x = (await rpc('server_owner_schedule_change', { p_by: me(c).id, p_change: id }, SR)) as unknown as { change_id: string; status: string; vehicle_name: string; effective_from: string; text: string; sha256: string; owner_name: string; previous: T; new: T } | null;
    if (!x) return notFound();
    const share = (bps: number) => `${+(bps / 100).toFixed(2)}%`;
    const title = SCHEDULE.docTitle(x.vehicle_name);
    return ok({ change_id: x.change_id, vehicle_name: x.vehicle_name, effective_from: x.effective_from, text: x.text, sha256: x.sha256, owner_name: x.owner_name, signed: x.status === 'applied',
      rows: [[SCHEDULE.insurance, money(x.previous.insurance_fee_cents, { cents: true }), money(x.new.insurance_fee_cents, { cents: true })],
        [SCHEDULE.tracker, money(x.previous.tracker_fee_cents, { cents: true }), money(x.new.tracker_fee_cents, { cents: true })],
        [SCHEDULE.share, share(x.previous.revenue_share_bps), share(x.new.revenue_share_bps)]],
      sign: await signBox({ docs: [{ kind: 'schedule_change', ref: x.change_id, sha: x.sha256, title }], role: 'owner', signer: x.owner_name, docsLabel: SCHEDULE.docsLabel, consent: '', button: SCHEDULE.button }) });
  },

  // ---------------------------------------------------------------- Forms A and B, C and D, the official registry form
  'owner.screenForm': async (c) => {
    const code = (c.params.code ?? '').toUpperCase();
    if (code !== 'A' && code !== 'B') return notFound();
    const o = await owner(c);
    if (!o) return notOwner();
    const forms = (await rpc('owner_screen_forms', { p_by: o.user.id }, SR)) as unknown as Array<{ code: string; status: string; document_id: string | null; signed_at: string | null; method: string | null }>;
    const f = forms.find((x) => x.code === code);
    if (!f) return notFound();
    const [p, { screenFormBlocks, SCREEN_FORM_TITLE }] = await Promise.all([import('@/server/signing/prepare'), import('@/features/owner-agreement/screen-forms')]);
    const title = SCREEN_FORM_TITLE[code];
    if (f.status === 'signed') return ok({ code, title, signed: { method: f.method, signed_at: f.signed_at, document_id: f.document_id } });
    const facts = await p.formABFacts(o.user.id, code);
    const view = await viewing();
    const spec = await p.formSpec(o.user.id, code, facts);
    const open = view ? null : (await p.findOpen(o.user.id, [spec])).get(spec.key) ?? null;
    return ok({ code, title, signed: null, blocks: screenFormBlocks(facts), viewing: view, prepare: !view && !open ? { targets: [spec.target], titles: [spec.title] } : null,
      spec: open ? { packet: [], requests: [{ id: open.id, sha: open.sha, title }], next: `/owner/documents/screen/${code.toLowerCase()}` } : null,
      sign: open ? await signBox({ docs: [{ kind: 'request', ref: open.id, sha: open.sha, title }], role: 'owner', signer: facts.owner.signer_name, docsLabel: 'the document', consent: SCREEN_FORM.consent(title), button: 'Sign' }) : null });
  },
  'owner.formC': async (c) => witnessRead(c, 'C'),
  'owner.formD': async (c) => witnessRead(c, 'D'),
  'owner.official': async (c) => {
    const id = c.params.id ?? '';
    if (!/^[0-9a-f-]{36}$/.test(id)) return notFound();
    const f = (await rpc('owner_form_official', { p_by: me(c).id, p_fill: id }, SR).catch(() => null)) as unknown as (Official & { file_key?: string }) | null;
    if (!f) return notFound();
    const { readableMissing } = await import('@/features/onboarding/missing');
    // the values and the mapping are what the web page hands its browser filler (features/official-forms/OfficialForm.tsx)
    return ok({ id: f.id, form_code: f.form_code, title: f.title, vehicle_name: f.vehicle_name, status: f.status, missing: readableMissing(f.missing), signed_document_id: f.signed_document_id,
      field_values: f.field_values, field_map: f.field_map });
  },
  'owner.officialTemplate': async (c) => {
    const id = c.params.id ?? '';
    if (!/^[0-9a-f-]{36}$/.test(id)) return notFound();
    const f = (await rpc('owner_form_official', { p_by: me(c).id, p_fill: id }, SR).catch(() => null)) as unknown as { file_key: string; form_code: string } | null;
    if (!f?.file_key) return notFound();
    const bytes = await (await (await import('@/integrations/storage')).storage()).get('documents', f.file_key);
    if (!bytes) return notFound();
    return ok({ name: `${f.form_code}.pdf`, b64: Buffer.from(bytes as Uint8Array).toString('base64') });
  },

  // ---------------------------------------------------------------- the partner and referral agreements
  'owner.partnerAgreement': async (c) => {
    const o = await owner(c);
    if (!o) return notOwner();
    const state = (await rpc('partner_agreement_state', { p_by: o.user.id }, SR)) as unknown as { status: string; method: string | null; signed_at: string | null; document_id: string | null } | null;
    if (!state) return notFound();
    const [p, { partnerAgreementBlocks, PARTNER_AGREEMENT_TITLE: title }] = await Promise.all([import('@/server/signing/prepare'), import('@/features/partner/agreement')]);
    const facts = await p.partnerFacts(o.user.id);
    if (!facts) return notFound();
    if (state.status === 'signed') return ok({ title, signed: state });
    const view = await viewing();
    const spec = await p.partnerSpec(o.user.id, facts);
    const open = view ? null : (await p.findOpen(o.user.id, [spec])).get(spec.key) ?? null;
    return ok({ title, signed: null, partner_number: facts.partner_number, blocks: partnerAgreementBlocks(facts), viewing: view, prepare: !view && !open ? { targets: [spec.target], titles: [spec.title] } : null,
      spec: open ? { packet: [], requests: [{ id: open.id, sha: open.sha, title }], next: '/owner/partner-agreement' } : null,
      sign: open ? await signBox({ docs: [{ kind: 'request', ref: open.id, sha: open.sha, title }], role: 'partner', signer: facts.partner.signer_name, docsLabel: 'the document', consent: PARTNER.consent, button: 'Sign' }) : null });
  },
  'owner.referralAgreement': async (c) => {
    const id = c.params.id ?? '';
    if (!UUID.test(id)) return notFound();
    const o = await owner(c);
    if (!o) return notOwner();
    const rows = (await rpc('server_referral_agreements', { p_by: o.user.id }, SR)) as unknown as Array<{ link_id: string; referred: string; status: string; signed_at: string | null; document_id: string | null }>;
    const state = rows.find((r) => r.link_id === id);
    if (!state) return notFound();
    const [p, { referralAgreementBlocks, REFERRAL_AGREEMENT_TITLE: title }] = await Promise.all([import('@/server/signing/prepare'), import('@/features/referral-agreement/agreement')]);
    const facts = await p.referralFacts(o.user.id, id);
    if (!facts) return notFound();
    if (state.status === 'signed') return ok({ title, referred: state.referred, signed: state });
    const view = await viewing();
    const spec = await p.referralSpec(o.user.id, facts);
    const open = view ? null : (await p.findOpen(o.user.id, [spec])).get(spec.key) ?? null;
    return ok({ title, referred: state.referred, signed: null, blocks: referralAgreementBlocks(facts), viewing: view, prepare: !view && !open ? { targets: [spec.target], titles: [spec.title] } : null,
      spec: open ? { packet: [], requests: [{ id: open.id, sha: open.sha, title }], next: `/owner/referral-agreement/${id}` } : null,
      sign: open ? await signBox({ docs: [{ kind: 'request', ref: open.id, sha: open.sha, title }], role: 'owner', signer: facts.referrer.signer_name, docsLabel: 'the document', consent: REFERRAL.consent, button: 'Sign' }) : null });
  },

  // ---------------------------------------------------------------- preparing, the signing session, the signatures
  'owner.prepare': async (c) => {
    // the website's own route, run for this call (the app's token is the session)
    const { POST } = await import('@/app/api/sign/prepare/route');
    const headers = new Headers({ 'content-type': 'application/json' });
    for (const h of ['user-agent', 'x-forwarded-for', 'cf-connecting-ip', 'x-real-ip', 'host']) { const v = c.req.headers.get(h); if (v) headers.set(h, v); }
    const r = await POST(new Request(c.req.url, { method: 'POST', headers, body: JSON.stringify(c.body.target) }));
    const j = (await r.json().catch(() => ({}))) as { ok?: boolean; message?: string };
    return r.ok && j.ok ? ok(j) : fail(r.status === 401 ? 'auth' : 'refused', j.message ?? `The server answered ${r.status}.`, r.status >= 400 ? r.status : 400);
  },
  'owner.esign': async ({ body }) => {
    const e = await import('@/server/actions/esign');
    const ctx: EsignContext = { kind: 'documents', docs: body.docs, role: body.role };
    if (body.op === 'start') return e.esignStart(ctx);
    if (!body.session) return fail('invalid', 'The signing has ended. Start again.');
    if (body.op === 'send_code') return e.esignSendCode(ctx, body.session, body.channel ?? 'sms');
    if (body.op === 'check_code') return e.esignCheckCode(ctx, body.session, body.code ?? '');
    if (!body.step) return fail('invalid', 'Nothing to record.');
    return e.esignStep(ctx, body.session, body.step as never);
  },
  'owner.signPackage': async ({ body }) => (await import('@/server/actions/signing')).signOwnerPackage(body.spec as unknown as OwnerPackageSpec, body.input as unknown as PackageInput),
  'owner.signWitness': async ({ body }) => (await import('@/server/actions/form-c')).signWitnessForm(body.form, body.id, body.sha, body.input as unknown as WitnessSignInput),
  'owner.signGovForms': async ({ params, body }) => {
    if (!UUID.test(params.vehicle ?? '')) return notFound();
    return (await import('@/server/actions/gov-forms-sign')).signGovernmentForms(params.vehicle!, body.forms, body.input as unknown as PackageInput);
  },
  'owner.signSchedule': async ({ params, body }) => (await import('@/server/actions/owner-billing')).signScheduleChange(params.id!, body.name, body.sha256, body.esign as unknown as EsignReady)
};

/** Form C (one financed or leased car) or Form D, as the pages /owner/documents/form-c/[vehicle] and /form-d give them. */
async function witnessRead(c: Any, form: 'C' | 'D') {
  const vehicle = c.params.vehicle ?? '';
  if (form === 'C' && !/^[0-9a-f-]{36}$/.test(vehicle)) return notFound();
  const o = await owner(c);
  if (!o) return notOwner();
  const forms = ((await rpc('owner_witnessed_forms', { p_by: o.user.id }, SR).catch(() => [])) ?? []) as unknown as WForm[];
  const f = forms.find((x) => (form === 'C' ? x.code === 'C' && x.vehicle_id === vehicle : x.code === 'D1'));
  if (!f) return notFound();
  const [p, w, { formCTerms }] = await Promise.all([import('@/server/signing/prepare'), import('@/features/owner-agreement/witnessed'), import('@/features/signing/terms')]);
  const title = form === 'C' ? w.FORM_TITLE.C : w.FORM_TITLE.D1;
  if (f.status === 'approved' || f.status === 'uploaded') return ok({ form, title, vehicle_name: f.vehicle_name, done: f.status });
  const signers = form === 'D' ? await p.companySigners() : null;
  const facts = form === 'C' ? await p.formCFacts(o.user.id, vehicle) : await p.formDFacts(o.user.id);
  if (!facts) return notFound();
  const view = await viewing();
  const spec = form === 'C' ? await p.formCSpec(o.user.id, o.home.owner.id, vehicle, facts) : await p.formDSpec(o.user.id, o.home.owner.id, facts, signers!);
  const open = view ? null : (await p.findOpen(o.user.id, [spec])).get(spec.key) ?? null;
  const blocks = form === 'C' ? w.screenFormCBlocks(facts) : w.screenFormDBlocks(facts, signers!);
  const acks = form === 'C' ? (blocks.find((b) => b.t === 'table' && b.head[0] === 'I acknowledge') as { rows: string[][] } | undefined)?.rows.map((r) => r[0]!) ?? [] : [];
  return ok({ form, title, vehicle_name: f.vehicle_name, done: null, blocks, viewing: view, prepare: !view && !open ? { targets: [spec.target], titles: [spec.title] } : null,
    owner_name: facts.owner.legal_name, statement: w.witnessStatement(facts.owner.legal_name), acknowledgments: acks, open,
    sign: open ? await signBox({ docs: [{ kind: 'request', ref: open.id, sha: open.sha, title }], role: 'owner', signer: facts.owner.legal_name, docsLabel: `Form ${form}`, consent: '', button: `Sign Form ${form}`, terms: form === 'C' ? formCTerms(acks) : [] }) : null });
}

/** The page /owner/sign: the package, the preview before approval, or nothing to sign (the same reads, in the same order). */
async function signPage(user: { id: string; email: string }, home: NonNullable<Awaited<ReturnType<typeof import('@/server/owner/data').ownerHome>>>) {
  const [p, m, pa, { documentBlocks }] = await Promise.all([import('@/server/signing/prepare'), import('@/features/owner-agreement/model'), import('@/features/partner/agreement'), import('@/features/owner-agreement/model')]);
  const view = await viewing();
  const partner = home.kind === 'partner';
  type ScreenForm = { code: 'A' | 'B'; title: string; status: 'needed' | 'signed' };
  const [checklist, facts, screen, pFacts] = await Promise.all([
    rpc('server_my_signing_checklist', { p_by: user.id }, SR).catch(() => null) as unknown as Promise<{ items: ChecklistItem[] } | null>,
    partner ? Promise.resolve(null) : p.ownerAgreementFacts(home.owner.id, user.id),
    partner ? Promise.resolve([] as ScreenForm[]) : (rpc('owner_screen_forms', { p_by: user.id }, SR).catch(() => []) as unknown as Promise<ScreenForm[]>).then((x) => x.filter((f) => f.status !== 'signed')),
    partner && home.partner?.agreement_status !== 'signed' ? p.partnerFacts(user.id) : Promise.resolve(null)
  ]);
  const packetSpecs = facts ? await p.packetSpecs(facts, home.owner.id, user.id) : [];
  const formSpecs = await Promise.all(screen.map(async (f) => p.formSpec(user.id, f.code, await p.formABFacts(user.id, f.code))));
  const paSpec = pFacts ? await p.partnerSpec(user.id, pFacts) : null;
  const all = [...packetSpecs, ...formSpecs, ...(paSpec ? [paSpec] : [])];
  const open = await p.findOpen(user.id, all);
  const missing = all.filter((d) => !open.has(d.key));
  const packet = packetSpecs.map((d) => ({ key: (d.target as { key: string }).key, title: d.title, blocks: d.blocks, sha: open.get(d.key)?.sha ?? '' }));
  const forms = formSpecs.map((d) => ({ code: (d.target as { code: 'A' | 'B' }).code, id: open.get(d.key)?.id ?? '', sha: open.get(d.key)?.sha ?? '', title: d.title, blocks: d.blocks }));
  const paDoc = paSpec && pFacts ? { id: open.get(paSpec.key)?.id ?? '', sha: open.get(paSpec.key)?.sha ?? '', facts: pFacts } : null;
  const docs = [...packet.map((d) => ({ key: d.key, title: d.title, blocks: d.blocks })), ...forms.map((f) => ({ key: `form-${f.code}`, title: f.title, blocks: f.blocks })),
    ...(paDoc ? [{ key: 'partner', title: pa.PARTNER_AGREEMENT_TITLE, blocks: pa.partnerAgreementBlocks(paDoc.facts) }] : [])];
  const inPackage = inPackageOf(packet.length, forms.map((f) => f.code), !!paDoc);
  const intake = home.vehicles.some((v) => v.onboarding_status === 'intake');
  const preview = !docs.length && !partner && intake ? await p.ownerAgreementPreviewFacts(home.owner.id, user.id).catch(() => null) : null;
  const previewDocs = preview?.preview ? m.packetKeys(preview).map((key) => ({ key, title: m.titleOf(preview, key), blocks: documentBlocks(preview, key) })) : [];
  const items = signItems(checklist?.items ?? [], inPackage, previewDocs.length > 0);
  const fmt = { money: (cents: number | null) => money(cents), pct, pending: m.PENDING };
  if (previewDocs.length && preview) return { mode: 'preview' as const, items, rows: ownerRows(preview as never, fmt, true), docs: previewDocs, notice: m.PREVIEW_NOTICE, pending: m.PENDING };
  const rows = facts ? ownerRows(facts as never, fmt) : paDoc ? partnerRows(paDoc.facts, pct) : [];
  const enrollment = packet.some((d) => d.key === 'enrollment');
  const esignDocs: EsignDoc[] = [...packet.map((d) => ({ kind: 'packet' as const, ref: d.key, sha: d.sha, title: d.title })), ...forms.map((x) => ({ kind: 'request' as const, ref: x.id, sha: x.sha, title: x.title })),
    ...(paDoc ? [{ kind: 'request' as const, ref: paDoc.id, sha: paDoc.sha, title: pa.PARTNER_AGREEMENT_TITLE }] : [])];
  const spec: OwnerPackageSpec = { packet: packet.map((d) => ({ key: d.key as never, sha: d.sha, title: d.title })),
    requests: [...forms.map((f) => ({ id: f.id, sha: f.sha, title: f.title })), ...(paDoc ? [{ id: paDoc.id, sha: paDoc.sha, title: pa.PARTNER_AGREEMENT_TITLE }] : [])] };
  const cosigners = facts?.cosigners ?? [];
  return {
    mode: 'sign' as const, items, rows, docs: docs.map((d) => ({ key: d.key, title: d.title, blocks: d.blocks })), intake, viewing: view,
    waiting: facts?.waiting_for_owners ? cosigners.map((x) => ({ id: x.id, name: x.name, status: x.status })) : null,
    prepare: docs.length && !view && missing.length ? { targets: missing.map((d) => d.target), titles: missing.map((d) => d.title) } : null,
    spec,
    sign: docs.length && !view && !missing.length ? await signBox({ docs: esignDocs, role: partner ? 'partner' : 'owner', signer: facts?.owner.signer_name ?? paDoc?.facts.partner.signer_name ?? home.owner.legal_name,
      docsLabel: docs.length > 1 ? `these ${docs.length} documents` : 'the document', consent: SIGN.consent(docs.length, cosigners), button: SIGN.button(docs.length),
      statements: enrollment ? (facts ? m.confirmationsOf(facts) : m.CONFIRMATIONS).map((x) => ({ code: x.code, text: x.text })) : [] }) : null
  };
}
