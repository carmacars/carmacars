import 'server-only';
import type { PortalFn } from './fns';
import { formOf as form } from './form';

// REQ-842 slice 2: named portal buttons of this area (see ./fns.ts). One line each: the app's name, the website's action.
// Files arrive as { name, type, b64 } and are handed on as the File the website's form sends. A button whose website
// handler is an /api route runs that route's own POST, as the signed-in person (src/server/mobile/context.ts).
const route = async (m: Promise<{ POST: (r: Request) => Promise<Response> }>, body: FormData | Record<string, unknown>) =>
  (await (await m).POST(new Request('https://app.local/api', body instanceof FormData ? { method: 'POST', body } : { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }))).json().catch(() => ({ ok: false, message: 'The server did not answer.' }));
const s = (v: unknown) => String(v ?? '');

export const FNS: Record<string, PortalFn> = {
  'booking.offersDo': async (p) => (await import('@/server/actions/offers')).offersDo(p.action as never, p.p as never),
  'booking.editRenter': async (p) => (await import('@/server/actions/offers')).editRenter(p as never),
  'booking.resendDriverLink': async (p) => (await import('@/server/actions/ops40')).staffResendDriverLink(s(p.signer)),
  'booking.agreementFill': async (p) => (await import('@/server/actions/agreements')).agreementFill(s(p.booking), p.p as never),
  'booking.agreementOverride': async (p) => (await import('@/server/actions/agreements')).agreementOverride(s(p.booking), s(p.reason)),
  'booking.agreementResend': async (p) => (await import('@/server/actions/agreements')).agreementResend(s(p.booking)),
  'booking.agreementRegenerate': async (p) => (await import('@/server/actions/agreements')).agreementRegenerate(s(p.booking)),
  'booking.agreementWordingSave': async (p) => (await import('@/server/actions/agreements')).agreementWordingSave(s(p.booking), p.p as never),
  'booking.agreementMarkSigned': async (p) => (await import('@/server/actions/agreements')).agreementMarkSignedScreenshot(form(p)),
  'booking.disputePackBuild': async (p) => (await import('@/server/actions/agreements')).disputePackBuild(s(p.booking), [], (p.variant ?? 'card') as never),
  'booking.disputePackPrepare': async (p) => (await import('@/server/actions/agreements')).disputePackPrepare(s(p.booking), s(p.due)),
  'booking.disputePackMarkSubmitted': async (p) => (await import('@/server/actions/agreements')).disputePackMarkSubmitted(s(p.booking)),
  'booking.disputePackAddId': async (p) => (await import('@/server/actions/agreements')).disputePackAddId(form(p)),
  'booking.staffDo': async (p) => (await import('@/server/actions/staff-tools')).staffDo(s(p.action), p.p as never),
  'booking.feeEvidenceUpload': async (p) => (await import('@/server/actions/fee-evidence')).feeEvidenceUpload(form(p)),
  'booking.staffLicenceUpload': async (p) => (await import('@/server/actions/sign-now')).staffLicenceUpload(form(p)),
  'booking.staffLicenceCheck': async (p) => (await import('@/server/actions/sign-now')).staffLicenceCheck(s(p.check)),
  'booking.staffDocumentUploadStart': async (p) => (await import('@/server/actions/sign-now')).staffDocumentUploadStart(s(p.booking), s(p.kind), s(p.type), Number(p.size)),
  'booking.staffDocumentUploadFinish': async (p) => (await import('@/server/actions/sign-now')).staffDocumentUploadFinish(s(p.ticket), p.details as never),
  'booking.prepareAgreementNow': async (p) => (await import('@/server/actions/sign-now')).prepareAgreementNow(s(p.booking)),
  'booking.signInPerson': async (p) => (await import('@/server/actions/sign-now')).signInPerson(p as never),
  'booking.renterMerge': async (p) => (await import('@/server/actions/supply')).renterMerge(s(p.keep), s(p.merge)),
  'booking.leadAct': async (p) => (await import('@/server/actions/sales-leads')).leadAct(s(p.action), p.p as never),
  'booking.handoverFieldPeople': async () => ({ ok: true, data: await (await import('@/server/actions/self-handover')).handoverFieldPeople() }),
  'booking.oneScreenHandover': async (p) => (await import('@/server/actions/self-handover')).oneScreenHandover(p as never),
  'booking.fieldAct': async (p) => (await import('@/server/actions/field')).fieldAct(p.action as never, p.p as never),
  'booking.handoverPhoto': async (p) => route(import('@/app/api/handover-photo/route'), form(p)),
  // REQ-1131: the rideshare papers (features/rideshare/RideshareStaffForm.tsx)
  'booking.rideshareUpload': async (p) => (await import('@/server/actions/ops-uploads')).uploadRideshareFile(form(p)),
  'booking.rideshareReady': async (p) => (await import('@/server/actions/ops-uploads')).markRideshareReady(s(p.request), s(p.booking)),
  'booking.handoverReuse': async (p) => route(import('@/app/api/handover-photo/reuse/route'), p),
  'booking.fieldUpload': async (p) => route(import('@/app/api/field/upload/route'), form(p)),
  'booking.fieldReuse': async (p) => route(import('@/app/api/field/reuse/route'), p),
  'booking.phoneDo': async (p) => route(import('@/app/api/staff/phone/route'), p)
};
