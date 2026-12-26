'use server';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { env } from '@/lib/env';
import type { ActionResult } from '@/features/forms/schemas';
import { storage } from '@/integrations/storage';
import { phoneLine } from '@/integrations/phone';
import { headers } from 'next/headers';
import { after } from 'next/server';
import { requestMeta } from '@/server/request';
import { compareSignatureWithId } from '@/server/signature-match';
import { geoFromHeaders } from '@/lib/platform/node-edge';
import { readToken, sha256Hex } from '@/server/links';
import { currentUser, findBooking } from '@/server/portal/data';
import { rolesOf } from '@/server/door';
import { CONSENTS, type ConsentCode } from '@/features/agreement/extra';
import { DOC_CONSENTS } from '@/features/signing/terms';
import { TITLES, type PacketKey } from '@/features/owner-agreement/model';
import type { EsignContext, EsignView } from '@/features/signing/types';
import { fail } from './common';

// The signing session of every signature (migration 0154): the renter's own (remote), an additional driver's (their
// link), one collected in person on a staff member's device, an amendment, a new version; since 0193 every other
// document signed on the site (the owner's agreements, schedules and forms, the partner, investment and staff
// agreements, an updated Vehicle Schedule) and another Owner's link. Each action
// finds the signer from the records (never from the page), then the database checks and records the step. The one-time
// code is made here, sent by text (the CarmaCars number) or by email, and only its hash is kept.
const SR = { role: 'service_role' as const };
type R<T = null> = ActionResult<T>;

interface Resolved {
  context: 'rental_agreement' | 'amendment' | 'agreement_version' | 'documents' | 'owner_cosigner'; signer_ref: string; booking_id: string | null; method: 'remote' | 'in_person';
  collected_by: string | null; documents: Array<{ title: string; sha256: string; kind?: string; ref?: string }>; owner_id?: string | null; role?: string;
}
interface CosignFacts { cosigner: { id: string; status: string }; owner: { id: string }; documents: Array<{ key: PacketKey; sha256: string }> }
const cosignFacts = async (token: string) => (/^[0-9a-f]{64}$/.test(token) ? ((await rpc('server_owner_cosigner_facts', { p_token: token }, SR)) as unknown as CosignFacts | null) : null);

async function resolve(ctx: EsignContext): Promise<Resolved> {
  if (ctx.kind === 'documents') {
    // the database checks each document: open, this signer's, the SHA-256 shown (app.esign_start_documents)
    const user = await currentUser();
    if (!user) throw new Error('Sign in first.');
    if (!ctx.docs.length) throw new Error('Nothing to sign here.');
    let owner: string | null = null;
    if (ctx.docs.some((d) => d.kind === 'packet')) {
      const { ownerHome } = await import('@/server/owner/data');
      owner = (await ownerHome(user))?.owner.id ?? null;
      if (!owner) throw new Error('This account is not an owner account.');
    }
    return { context: 'documents', signer_ref: user.id, booking_id: null, method: 'remote', collected_by: null, owner_id: owner, role: ctx.role,
      documents: ctx.docs.map((d) => ({ title: d.title.slice(0, 160), sha256: d.sha.toLowerCase(), kind: d.kind, ref: d.ref })) };
  }
  if (ctx.kind === 'cosigner') {
    const f = await cosignFacts(ctx.token);
    if (!f || f.cosigner.status !== 'pending') throw new Error('Nothing is waiting for your signature.');
    return { context: 'owner_cosigner', signer_ref: f.cosigner.id, booking_id: null, method: 'remote', collected_by: null, owner_id: f.owner.id,
      documents: f.documents.map((d) => ({ title: TITLES[d.key] ?? d.key, sha256: d.sha256, kind: 'packet', ref: d.key })) };
  }
  if (ctx.kind === 'renter') {
    const user = await currentUser();
    if (!user) throw new Error('Sign in first.');
    const b = await findBooking(user, ctx.number);
    if (!b) throw new Error('Booking not found');
    const g = (await rpc('server_esign_signer', { p_booking: b.id, p_user: user.id }, SR)) as unknown as { signer_id: string; documents: Resolved['documents'] } | null;
    if (!g) throw new Error('There is no agreement waiting for your signature. Reload the page.');
    return { context: 'rental_agreement', signer_ref: g.signer_id, booking_id: b.id, method: 'remote', collected_by: null, documents: g.documents };
  }
  if (ctx.kind === 'driver') {
    const t = await readToken<{ s: string; v?: number }>('driver-sign', ctx.token);
    if (!t || (await rpc('server_driver_link_valid', { p_signer: t.s, p_version: t.v ?? 1 }, SR)) !== true) throw new Error('This link has expired. Ask the renter to send a new one.');
    const g = (await rpc('server_esign_signer', { p_booking: null as unknown as string, p_user: null as unknown as string, p_signer: t.s }, SR)) as unknown as { signer_id: string; booking_id: string; documents: Resolved['documents'] } | null;
    if (!g) throw new Error('This agreement is no longer waiting for your signature.');
    return { context: 'rental_agreement', signer_ref: g.signer_id, booking_id: g.booking_id, method: 'remote', collected_by: null, documents: g.documents };
  }
  if (ctx.kind === 'in_person') {
    const user = await currentUser();
    if (!user) throw new Error('Sign in first.');
    const roles = await rolesOf(user.id);
    if (!roles.admin && !roles.va && !roles.field) throw new Error('Only staff collect signatures in person.');
    const g = (await rpc('server_esign_signer', { p_booking: ctx.booking, p_user: null as unknown as string, p_signer: ctx.signer }, SR)) as unknown as { signer_id: string; booking_id: string; documents: Resolved['documents'] } | null;
    if (!g) throw new Error('That signer has nothing to sign on this booking.');
    return { context: 'rental_agreement', signer_ref: g.signer_id, booking_id: g.booking_id, method: 'in_person', collected_by: user.id, documents: g.documents };
  }
  if (ctx.kind === 'amendment') {
    const user = await currentUser();
    if (!user) throw new Error('Sign in first.');
    const b = await findBooking(user, ctx.number);
    if (!b || !b.change_requests.some((c) => c.id === ctx.requestId)) throw new Error('Not found');
    const { changeFacts, openAmendment } = await import('@/server/portal/change');
    const f = await changeFacts(ctx.requestId, user.id);
    if (!f.open) throw new Error('This change is no longer waiting for your answer.');
    const a = await openAmendment(f, user.id);
    return { context: 'amendment', signer_ref: a.id, booking_id: b.id, method: 'remote', collected_by: null, documents: [{ title: `Amendment ${a.number}`, sha256: a.sha }] };
  }
  // a new version of the agreement: the signer's own link (or opened on a staff member's device)
  const link = (await rpc('server_agreement_version_link', { p_token: ctx.token }, SR)) as unknown as { signer_id: string; status: string; booking: { id: string }; version: { status: string; carmacars_sha256: string; blindspot_sha256: string | null; version_no: number } } | null;
  if (!link || link.status !== 'waiting' || link.version.status !== 'awaiting_signature') throw new Error('This version of the agreement is no longer waiting for your signature.');
  let collected: string | null = null;
  if (ctx.inPerson) {
    const user = await currentUser();
    const roles = user ? await rolesOf(user.id) : null;
    if (!user || !roles || (!roles.admin && !roles.va && !roles.field)) throw new Error('Only staff collect signatures in person.');
    collected = user.id;
  }
  return { context: 'agreement_version', signer_ref: link.signer_id, booking_id: link.booking.id, method: collected ? 'in_person' : 'remote', collected_by: collected,
    documents: [{ title: `CarmaCars rental agreement, version ${link.version.version_no}`, sha256: link.version.carmacars_sha256 },
      ...(link.version.blindspot_sha256 ? [{ title: `Blind Spot rental agreement, version ${link.version.version_no}`, sha256: link.version.blindspot_sha256 }] : [])] };
}

/** The session of this signer and these documents. A renter's own stays for as long as what it signs is open with the
 *  same text; every other one for two hours. */
export async function esignStart(ctx: EsignContext): Promise<R<EsignView>> {
  try {
    const r = await resolve(ctx);
    const meta = await requestMeta();
    const v = (await rpc('server_esign_start', { p: { context: r.context, signer_ref: r.signer_ref, booking_id: r.booking_id, method: r.method, collected_by: r.collected_by,
      documents: r.documents, owner_id: r.owner_id ?? null, role: r.role ?? null, ip: meta.ip ?? null, user_agent: meta.userAgent } as unknown as Json }, SR)) as unknown as EsignView;
    // coming back to a signing: the name and the drawings (resolve() above has just checked who is asking)
    return { ok: true, data: { ...v, ...(await keptOf(v.id).catch(() => ({}))) } };
  } catch (e) { return fail(e); }
}

async function keptOf(session: string): Promise<Pick<EsignView, 'kept' | 'path'>> {
  const k = (await rpc('server_esign_kept', { p_session: session }, SR)) as unknown as { full_name: string | null; signature_path: string | null; initials_path: string | null } | null;
  if (!k) return {};
  const png = async (key: string | null) => {
    const b = key ? await (await storage()).get('agreements', key) : null;
    return b ? `data:image/png;base64,${btoa(Array.from(b, (c) => String.fromCharCode(c)).join(''))}` : null;
  };
  const [signature_png, initials_png] = await Promise.all([png(k.signature_path), png(k.initials_path)]);
  // the path only with its picture: the page never signs with a drawing it cannot show
  return { kept: { full_name: k.full_name, signature_png, initials_png }, ...(signature_png && k.signature_path ? { path: k.signature_path } : {}) };
}

/** Is this session the signer's? Each step checks it again from the records (a session id alone is not enough), without
 *  rendering anything. */
async function own(ctx: EsignContext, session: string): Promise<EsignView> {
  const o = (await rpc('server_esign_owner', { p_session: session }, SR)) as unknown as { signer_ref: string; context: string; booking_id: string | null } | null;
  if (!o) throw new Error('This signing has ended: reload the page');
  let ok = false;
  if (ctx.kind === 'driver') {
    const t = await readToken<{ s: string }>('driver-sign', ctx.token);
    ok = !!t && t.s === o.signer_ref && o.context === 'rental_agreement';
  } else if (ctx.kind === 'cosigner') {
    const f = await cosignFacts(ctx.token);
    ok = !!f && f.cosigner.id === o.signer_ref && o.context === 'owner_cosigner';
  } else if (ctx.kind === 'documents') {
    const user = await currentUser();
    ok = !!user && user.id === o.signer_ref && o.context === 'documents';
  } else if (ctx.kind === 'version') {
    const link = (await rpc('server_agreement_version_link', { p_token: ctx.token }, SR)) as unknown as { signer_id: string } | null;
    ok = !!link && link.signer_id === o.signer_ref && o.context === 'agreement_version';
  } else {
    const user = await currentUser();
    if (user && ctx.kind === 'in_person') {
      const roles = await rolesOf(user.id);
      ok = (roles.admin || roles.va || roles.field) && o.booking_id === ctx.booking && o.signer_ref === ctx.signer && o.context === 'rental_agreement';
    } else if (user && (ctx.kind === 'renter' || ctx.kind === 'amendment')) {
      const b = await findBooking(user, ctx.number);
      ok = !!b && b.id === o.booking_id && o.context === (ctx.kind === 'renter' ? 'rental_agreement' : 'amendment')
        && (ctx.kind === 'renter' || b.change_requests.some((c) => c.id === ctx.requestId));
    }
  }
  if (!ok) throw new Error('This signing has ended: reload the page');
  return (await rpc('server_esign_view', { p_session: session }, SR)) as unknown as EsignView;
}

const fakeLine = () => env().QUO_PROVIDER !== 'quo' && env().APP_ENV !== 'production';

/** A one-time code by text or by email. Locally (the fake text line) the code is shown on the page for the tests. */
export async function esignSendCode(ctx: EsignContext, session: string, channel: 'sms' | 'email'): Promise<R<EsignView & { devCode?: string }>> {
  try {
    await own(ctx, session);
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000).padStart(6, '0');
    const meta = await requestMeta();
    const to = (await rpc('server_esign_code_set', { p_session: session, p_channel: channel, p_hash: await sha256Hex(new TextEncoder().encode(`${session}:${code}`)), p_ip: meta.ip ?? undefined, p_user_agent: meta.userAgent }, SR)) as unknown as
      { to: string; from: string | null; name: string; booking_id: string | null };
    if (channel === 'sms') {
      if (!to.from) throw new Error('The CarmaCars number is not set (Site settings, Phone): use the email instead.');
      const res = await phoneLine().sendText({ from: to.from, to: to.to, body: `CarmaCars signing code: ${code}. It expires in 10 minutes. Never share it; we never ask for it by phone.` });
      if (!res.ok) throw new Error(`The text could not be sent: ${res.error ?? 'refused'}. Use the email instead.`);
    } else {
      await rpc('server_esign_code_email', { p_session: session, p_code: code }, SR);
    }
    const v = (await rpc('server_esign_view', { p_session: session }, SR)) as unknown as EsignView;
    return { ok: true, data: fakeLine() ? { ...v, devCode: code } : v };
  } catch (e) { return fail(e); }
}

export async function esignCheckCode(ctx: EsignContext, session: string, code: string): Promise<R<EsignView & { wrong?: boolean }>> {
  try {
    await own(ctx, session);
    const meta = await requestMeta();
    const v = (await rpc('server_esign_code_check', { p_session: session, p_hash: await sha256Hex(new TextEncoder().encode(`${session}:${code.replace(/\D/g, '')}`)), p_ip: meta.ip ?? undefined, p_user_agent: meta.userAgent }, SR)) as unknown as EsignView & { wrong?: boolean };
    return v.wrong ? { ok: false, code: 'invalid', message: 'That code does not match. Check it and try again, or ask for a new one.', fieldErrors: { code: 'That code does not match.' } }
      // the code is confirmed: what was kept behind it comes back now
      : { ok: true, data: { ...v, ...(await keptOf(session).catch(() => ({}))) } };
  } catch (e) { return fail(e); }
}

function pngBytes(dataUrl: string, min = 120): Uint8Array | null {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl ?? '');
  if (!m) return null;
  const bin = Uint8Array.from(atob(m[1]!), (c) => c.charCodeAt(0));
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  return bin.length > min && bin.length < 400_000 && sig.every((v, i) => bin[i] === v) ? bin : null;
}

export type EsignStep =
  | { kind: 'viewed' } | { kind: 'document_opened'; title: string }
  | { kind: 'initial'; code: string; png?: string; typed?: string }
  | { kind: 'initial_clear'; code: string }
  | { kind: 'consent'; code: ConsentCode }
  | { kind: 'geolocation'; lat: number; lng: number; accuracy: number }
  | { kind: 'full_name'; fullName: string }
  // REQ-186 (5420): the signature is always drawn; the full name is its own field
  | { kind: 'signature'; png: string; fullName?: string };

/** One step of the signer. Drawn initials and the signature are stored privately; the step keeps their key. */
export async function esignStep(ctx: EsignContext, session: string, step: EsignStep): Promise<R<EsignView & { path?: string }>> {
  try {
    await own(ctx, session);
    const meta = await requestMeta();
    const h = await headers();
    let detail: Record<string, unknown> = {};
    let path: string | undefined;
    const store = async (png: Uint8Array, what: string) => {
      const key = `esign/${session}/${what}-${crypto.randomUUID()}.png`;
      await (await storage()).put('agreements', key, png, 'image/png');
      return key;
    };
    if (step.kind === 'initial') {
      if (step.png) { const b = pngBytes(step.png, 80); if (!b) throw new Error('Initial in the box.'); path = await store(b, `initials-${step.code}`); detail = { code: step.code, path }; }
      else if ((await import('@/server/mobile/site-signing')).signsOnSite()) throw new Error((await import('@/server/mobile/site-signing')).signOnSiteWords());
      else detail = { code: step.code, typed: true, text: (step.typed ?? '').slice(0, 10) };
    } else if (step.kind === 'initial_clear') detail = { code: step.code };
    else if (step.kind === 'consent') {
      const texts: Record<string, string> = ctx.kind === 'documents' || ctx.kind === 'cosigner' ? DOC_CONSENTS : CONSENTS;
      if (!texts[step.code]) throw new Error('Unknown consent.');
      detail = { code: step.code, text: texts[step.code] };
    }
    else if (step.kind === 'geolocation') detail = { lat: step.lat, lng: step.lng, accuracy: step.accuracy };
    else if (step.kind === 'document_opened') detail = { title: step.title.slice(0, 120) };
    else if (step.kind === 'full_name') detail = { full_name: (step.fullName ?? '').trim().slice(0, 120) };
    else if (step.kind === 'signature') {
      const b = step.png ? pngBytes(step.png) : null;
      if (!b) throw new Error('Draw your signature in the box.');
      // REQ-186: compared with the signature on the signer's ID. REQ-1110 (Dec 12: a renter waited over 49 seconds and
      // could not pay): never while the signer waits. The signature is saved now; the comparison runs after the answer
      // and writes its result (server_esign_id_match_set), which raises the staff To do on a mismatch or unclear result.
      path = await store(b, 'signature');
      const g = geoFromHeaders((n) => h.get(n));
      detail = { method: 'drawn', path, full_name: (step.fullName ?? '').trim().slice(0, 120) || undefined, id_match: 'not_checked', id_match_reason: 'Checked against the ID after signing',
        ip_place: g.country ? { city: g.city, region: g.region, country: g.country } : undefined };
      after(async () => {
        const m = await compareSignatureWithId(session, b);
        await rpc('server_esign_id_match_set', { p_session: session, p_result: m.result, p_reason: m.reason }, SR).then(() => undefined, () => undefined);
      });
    }
    const v = (await rpc('server_esign_step', { p_session: session, p_kind: step.kind, p_detail: detail as unknown as Json, p_ip: meta.ip ?? undefined, p_user_agent: meta.userAgent }, SR)) as unknown as EsignView;
    return { ok: true, data: { ...v, path } };
  } catch (e) { return fail(e); }
}

/** Release 48 (2911): what this signer has saved (a signature, initials: yes or no, never the key) and their initials.
 *  Only the signed-in renter's own booking (or amendment); a driver's link or a staff member's device gets nothing. */
export async function esignSaved(ctx: EsignContext, session: string): Promise<R<{ saved_signature: boolean; saved_initials: boolean; initials: string | null }>> {
  try {
    if (ctx.kind !== 'renter' && ctx.kind !== 'amendment') return { ok: true, data: { saved_signature: false, saved_initials: false, initials: null } };
    await own(ctx, session);
    const d = (await rpc('server_esign_saved', { p_session: session }, SR)) as unknown as { saved_signature: boolean; saved_initials: boolean; initials: string | null };
    return { ok: true, data: d };
  } catch (e) { return fail(e); }
}

/** One tap (2911): the renter's saved initials on every key term, or their saved signature. The database finds them
 *  from the booking's renter; the page never sends or sees the stored key. */
export async function esignUseSaved(ctx: EsignContext, session: string, part: 'initials' | 'signature'): Promise<R<EsignView>> {
  try {
    if (ctx.kind !== 'renter' && ctx.kind !== 'amendment') throw new Error('Draw it in the box.');
    await own(ctx, session);
    const meta = await requestMeta();
    const v = (await rpc('server_esign_use_saved', { p_session: session, p_part: part, p_ip: meta.ip ?? undefined, p_user_agent: meta.userAgent }, SR)) as unknown as EsignView;
    return { ok: true, data: v };
  } catch (e) { return fail(e); }
}

/** A wrong mobile number while signing (migration 0183): the signed-in renter, or the staff member collecting the
 *  signature in person, corrects it; the next code goes there and the renter's profile keeps it. */
export async function esignSetMobile(ctx: EsignContext, session: string, phone: string): Promise<R<EsignView>> {
  try {
    if (ctx.kind !== 'renter' && ctx.kind !== 'amendment' && ctx.kind !== 'in_person') throw new Error('Ask the renter or CarmaCars to correct the number for you.');
    await own(ctx, session);
    const { toE164 } = await import('@/features/auth/phone');
    const e164 = toE164(phone);
    if (!e164) throw new Error('Enter a Canadian or US mobile number.');
    const user = await currentUser();
    const v = (await rpc('server_esign_set_mobile', { p_session: session, p_mobile: e164, p_by: user!.id }, SR)) as unknown as EsignView;
    return { ok: true, data: v };
  } catch (e) { return fail(e); }
}
