import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { PARTNER } from '@/features/mobile-api/routes/partner';
import type { PackageInput } from '@/features/signing/PackageSignForm';
import type { AreaHandlers, Ctx } from '../routes';
import { fail, me, ok, SR } from '../util';

// Handlers for the routes in src/features/mobile-api/routes/partner.ts (REQ-989, 6433). Each is the server action the website's
// /owner/partner and /partner-invite/[token] pages use; the database decides who may do what (only the partner, its own cars).
type Any = Ctx<keyof typeof PARTNER>;
const TOKEN = /^[0-9a-f]{64}$/;
const form = (o: Record<string, string | undefined | null>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) if (v != null) f.set(k, v); return f; };

async function partnerHome(c: Any) {
  const u = me(c);
  const home = await (await import('@/server/owner/data')).ownerHome({ id: u.id, email: u.email } as never);
  return home?.kind === 'partner' ? u : null;
}
const notPartner = () => fail('not_partner', 'Only a partner account opens this page.', 403);

export const PARTNER_H: AreaHandlers<keyof typeof PARTNER> = {
  // the website's /owner/partner: the desk, and for each agreement to sign what the signing offers (the same as PackageSignForm)
  'owner.partnerDesk': async (c) => {
    const u = await partnerHome(c);
    if (!u) return notPartner();
    const [desk, { DOC_TERMS, DOC_CONSENTS }, view] = await Promise.all([rpc('server_partner_desk', { p_by: u.id }, SR) as unknown as Promise<{ partner: { business_name: string }; agreements: Array<{ id: string; title: string; document_sha256: string; can_sign: boolean }> }>,
      import('@/features/signing/terms'), import('@/server/view-as').then((m) => m.viewAs())]);
    const viewing = !!view;
    const name = desk.partner.business_name;
    const agreements = desk.agreements.map((a) => ({ ...a, sign: a.can_sign && !viewing ? {
      docs: [{ kind: 'partner_booking' as const, ref: a.id, sha: a.document_sha256, title: a.title }], role: 'partner' as const, signer: name, docsLabel: a.title,
      consent: `I sign ${a.title} for ${name}, as the car's owner.`, button: 'Sign', terms: DOC_TERMS, consents: DOC_CONSENTS, plain: [], statements: [] } : null }));
    return ok({ ...desk, agreements, viewing });
  },
  'owner.partnerCarAdd': async ({ body: b }) => (await import('@/server/actions/partner-portal')).partnerCarAdd(null, form(b)),
  'owner.partnerCarsCsv': async (c) => (await import('@/server/actions/partner-portal')).partnerCarsImport(null, await c.req.formData()),
  'owner.partnerPrice': async ({ body: b }) => (await import('@/server/actions/partner-portal')).partnerPrice(b.vehicle_id, { daily: b.daily, three_day: b.three_day ?? '', weekly: b.weekly ?? '', note: b.note }),
  'owner.partnerPriceWithdraw': async ({ body }) => (await import('@/server/actions/partner-portal')).partnerPriceWithdraw(body.id),
  'owner.partnerBlock': async ({ body }) => (await import('@/server/actions/partner-portal')).partnerBlock(body),
  'owner.partnerUnblock': async ({ body }) => (await import('@/server/actions/partner-portal')).partnerUnblock(body.id),
  'owner.partnerPolicy': async (c) => (await import('@/server/actions/partner-portal')).partnerPolicy(null, await c.req.formData()),
  'owner.partnerAvailability': async ({ body: b }) => (await import('@/server/actions/partner-portal')).partnerAvailability(null, form({ method: b.method, detail: b.detail ?? '' })),
  'owner.partnerAgreementFile': async (c) => (await import('@/server/actions/partner-portal')).partnerAgreementFile(null, await c.req.formData()),
  'owner.partnerVinList': async (c) => (await import('@/server/actions/partner-portal')).partnerVinList(null, await c.req.formData()),
  'owner.partnerFileRemove': async ({ body }) => (await import('@/server/actions/partner-portal')).partnerFileRemove(body.id),
  'owner.partnerSign': async ({ body }) => (await import('@/server/actions/partner-portal')).partnerSignBooking({ id: body.id, sha: body.sha, title: body.title }, body.input as unknown as PackageInput),
  // the invite link (public): what it is for or why it no longer works; then registering, as the website's page does
  'link.partnerInvite': async ({ params }) => {
    if (!TOKEN.test(params.token ?? '')) return fail('not_found', 'This link is not a CarmaCars partner invite.', 404);
    return ok(await rpc('server_partner_invite_peek', { p_token: params.token! }, SR));
  },
  'link.partnerInviteClaim': async ({ params, body: b }) => {
    if (!TOKEN.test(params.token ?? '')) return fail('not_found', 'This link is not a CarmaCars partner invite.', 404);
    const fd = form({ business_name: b.business_name, contact_name: b.contact_name, email: b.email, phone: b.phone });
    fd.set('cf-turnstile-response', b.turnstile ?? '');
    return (await import('@/server/actions/partner-portal')).claimPartnerInvite(params.token!, null, fd);
  }
};
