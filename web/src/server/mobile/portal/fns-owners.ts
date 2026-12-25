import 'server-only';
import type { PortalFn } from './fns';
import { inviteAccount, sendPasswordLink } from '@/server/actions/admin-portal';
import { addCosigner, countersignInvestment, removeCosigner, resendCosigner } from '@/server/actions/legal';
import { investorLibrarySave } from '@/server/actions/investor-library';
import { createSignRequest, prepareGeneratedAgreement, sendGeneratedAgreement, voidSignRequest } from '@/server/actions/manual-records';
import { addCarFacts, addOwner, approveWithTerms, carModeChange, carPaySet, carTermsCancel, carTermsChange, chooseFirstLast, creditNote, issueInvoice, payInvoiceOutside, pickOwner, resendInvoice,
  saveDraft, saveTerms, sendSetupEmail, staffAddOwnerCar, voidInvoice } from '@/server/actions/owner-billing';
import { ownerStageAct } from '@/server/actions/owner-stages';
import { savePartnerPayout } from '@/server/actions/supply';
import { staffDo } from '@/server/actions/staff-tools';
import { vinClassHint, vinClassOptions, vinFacts } from '@/server/actions/vin';
import { instantOfTorontoInput } from '@/lib/dates';
import { POST as chequePhoto } from '@/app/api/staff/partner-invoice/route';
import { POST as permitRead } from '@/app/api/permit/read/route';
import { GET as addressSuggest } from '@/app/api/address/route';
import { GET as addressPlace } from '@/app/api/address/place/route';
import { vinModels } from '@/server/actions/vin';
import { dataUrl, formOf } from './upload';

// REQ-842 slice 5 (owners): named portal buttons of this area (see ./fns.ts). One line each: the app's name, the website's action.
// A form action takes FormData: the app sends p.fields (text) and p.files ({ name, type, b64 }) and the web's own action reads them.
const form = (p: Record<string, unknown>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries((p.fields ?? {}) as Record<string, string>)) fd.set(k, v);
  for (const [k, f] of Object.entries((p.files ?? {}) as Record<string, { name: string; type: string; b64: string } | null>)) if (f) fd.set(k, new File([Buffer.from(f.b64, 'base64')], f.name, { type: f.type }));
  return fd;
};
// The website's own route handlers, called with the request the browser would send (the same as fns-fleet.ts).
const HOST = 'https://app.carmacars.invalid';
const route = async (h: (r: Request) => Promise<Response>, path: string, init: RequestInit = {}) => {
  const res = await h(new Request(`${HOST}${path}`, init));
  const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return res.ok && j.ok !== false ? { ok: true as const, data: j } : { ok: false as const, code: 'refused', message: String(j.message ?? j.error ?? 'That did not finish. Try again.') };
};
const paths = (p: Record<string, unknown>) => (p.paths ?? []) as string[];

export const FNS: Record<string, PortalFn> = {
  // the payout account an Admin types for an owner (features/owner/OwnerForms.tsx PayoutForm)
  'owners.savePayoutAccount': async (p) => (await import('@/server/actions/owner')).adminSavePayoutAccount(p.ownerId as string, p.p as never),
  'owners.sendPasswordLink': (p) => sendPasswordLink(p.userId as string),
  'owners.inviteAccount': (p) => inviteAccount(p.i as never),
  'owners.addCosigner': (p) => addCosigner(p.ownerId as string, form(p)),
  'owners.removeCosigner': (p) => removeCosigner(p.ownerId as string, p.id as string, p.reason as string),
  'owners.resendCosigner': (p) => resendCosigner(p.ownerId as string, p.id as string),
  'owners.countersignInvestment': (p) => countersignInvestment(p.investorId as string, p.agreementId as string),
  'owners.investorLibrarySave': (p) => investorLibrarySave(form(p)),
  'owners.createSignRequest': (p) => createSignRequest(form(p)),
  'owners.voidSignRequest': (p) => voidSignRequest(p.id as string, p.reason as string, paths(p)),
  'owners.prepareGeneratedAgreement': (p) => prepareGeneratedAgreement(p.docType as never, p.who as string),
  'owners.sendGeneratedAgreement': (p) => sendGeneratedAgreement(p.docType as never, p.who as string, p.values as never, p.exemption as never, paths(p), p.reissue as boolean),
  'owners.pickOwner': (p) => pickOwner(p.q as string),
  'owners.addCarFacts': (p) => addCarFacts((p.ownerId as string | null) ?? null, p.mode as string),
  'owners.staffAddOwnerCar': (p) => staffAddOwnerCar(form(p)),
  'owners.addOwner': (p) => addOwner(p.i as never),
  'owners.approveWithTerms': (p) => approveWithTerms(p.applicationId as string, p.cars as never, p.commission as never),
  'owners.sendSetupEmail': (p) => sendSetupEmail(p.applicationId as string),
  'owners.carTermsChange': (p) => carTermsChange(p.t as never, paths(p)),
  'owners.carTermsCancel': (p) => carTermsCancel(p.t as never, paths(p)),
  'owners.carModeChange': (p) => carModeChange(p.t as never, paths(p)),
  'owners.carPaySet': (p) => carPaySet(p.t as never, paths(p)),
  'owners.saveTerms': (p) => saveTerms(p.t as never, paths(p)),
  'owners.chooseFirstLast': (p) => chooseFirstLast(p.c as never, paths(p)),
  'owners.issueInvoice': (p) => issueInvoice(p.id as string, paths(p), p.email as boolean),
  'owners.saveDraft': (p) => saveDraft(p.d as never, paths(p)),
  'owners.creditNote': (p) => creditNote(p.id as string, p.amountCents as number, p.reason as string, paths(p)),
  'owners.payInvoiceOutside': (p) => payInvoiceOutside(p.id as string, p.input as never, p.status as string, paths(p)),
  'owners.resendInvoice': (p) => resendInvoice(p.id as string, paths(p)),
  'owners.voidInvoice': (p) => voidInvoice(p.id as string, p.reason as string, p.reissue as boolean, paths(p)),
  'owners.ownerStage': (p) => ownerStageAct(p.vehicleId as string, p.op === 'appointment' ? { op: 'appointment', at: instantOfTorontoInput(p.at) as string, place: p.place as string } : { op: 'visited', fees_paid: true }),
  'owners.partnerInvoice': (p) => staffDo(p.action as string, p.p as Record<string, unknown>, paths(p)),
  'owners.savePartnerPayout': (p) => savePartnerPayout(form(p)),
  'owners.vinFacts': (p) => vinFacts(p.vin as string),
  'owners.vinClassOptions': () => vinClassOptions(),
  'owners.chequePhoto': (p) => route(chequePhoto, '/api/staff/partner-invoice', { method: 'POST', body: formOf(p) }),
  'owners.permitRead': (p) => route(permitRead, '/api/permit/read', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ image: dataUrl(p.file) }) }),
  'owners.addressSuggest': (p) => route(addressSuggest, `/api/address?q=${encodeURIComponent(String(p.q ?? ''))}&s=${encodeURIComponent(String(p.s ?? ''))}${p.w ? '&w=1' : ''}`),
  'owners.addressPlace': (p) => route(addressPlace, `/api/address/place?id=${encodeURIComponent(String(p.id ?? ''))}&s=${encodeURIComponent(String(p.s ?? ''))}`),
  'owners.vinModels': (p) => vinModels(p.make as string, p.year as number),
  'owners.vinClassHint': (p) => vinClassHint(p.q as never)
};
