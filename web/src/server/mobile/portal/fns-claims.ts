import 'server-only';
import type { PortalFn } from './fns';
import { uploadAdminDocument } from '@/server/actions/admin-portal';
import { financeFeedSync } from '@/server/actions/finance';
import { payIdentityReveal, spendDo } from '@/server/actions/field-work';
import { insuranceDo, insuranceFaxInfo, insuranceFaxMarked, insuranceParse } from '@/server/actions/insurance';
import { offersDo } from '@/server/actions/offers';
import { logExpense } from '@/server/actions/ops-uploads';
import { staffDo, staffRead, uploadNotice, uploadRentalForm, uploadRentalSignature } from '@/server/actions/staff-tools';
import { draftClose, draftSave } from '@/server/actions/supply';

// REQ-842 slice 5: named portal buttons of the claims area (see ./fns.ts). One line each: the app's name, the website's action.
// A file arrives as { name, type, b64 } (the app has no multipart route for portal buttons): file() makes the form field the action reads.
type Pic = { name: string; type: string; b64: string };
const file = (x: unknown) => { const f = x as Pic; return new File([Buffer.from(f.b64, 'base64')], f.name, { type: f.type }); };
const form = (p: Record<string, unknown>) => { const fd = new FormData(); fd.set('file', file(p.file)); for (const [k, v] of Object.entries(p)) if (k !== 'file') fd.set(k, String(v)); return fd; };
const vision = async (p: Record<string, unknown>) => (await (await import('@/app/api/staff/vision/route')).POST(new Request('https://app.invalid/api/staff/vision', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(p) }))).json();

export const FNS: Record<string, PortalFn> = {
  'claims.uploadAdminDocument': (p) => uploadAdminDocument(form(p)),
  'claims.uploadNotice': (p) => uploadNotice(form(p)),
  'claims.uploadRentalForm': (p) => uploadRentalForm(form(p)),
  'claims.uploadRentalSignature': (p) => uploadRentalSignature(form(p)),
  'claims.logExpense': (p) => { const fd = new FormData(); (p.photos as unknown[]).forEach((x) => fd.append('photos', file(x))); fd.set('expense', JSON.stringify(p.expense)); return logExpense(fd); },
  'claims.vision': (p) => vision(p),
  'claims.expenseContext': () => staffRead('expense_context'),
  'claims.tollReadContext': () => staffRead('toll_read_context'),
  'claims.financeFeedSync': () => financeFeedSync(),
  'claims.recordBookingPayment': (p) => offersDo('record_booking_payment', p.p as Record<string, unknown>),
  'claims.fieldSpendDecide': (p) => spendDo('field_spend_decide', p.p as never),
  'claims.fieldSpendPaidBack': (p) => spendDo('field_spend_paid_back', p.p as never),
  'claims.reimbursementPaid': (p) => spendDo('reimbursement_paid', p.p as never),
  'claims.payIdentityReveal': (p) => payIdentityReveal({ user: p.user as string, what: p.what as 'sin' | 'cheque', reason: p.reason as string }),
  'claims.faxInfo': (p) => insuranceFaxInfo(p.booking as string),
  'claims.faxMarked': (p) => insuranceFaxMarked({ booking: p.booking as string, to: p.to as string, version: p.version as number }),
  'claims.insuranceParse': (p) => insuranceParse(p.text as string, p.insurers as string[]),
  'claims.insurerInvoiceSave': (p) => insuranceDo('insurer_invoice_save', p.p as Record<string, unknown>),
  'claims.insurerInvoiceSend': (p) => insuranceDo('insurer_invoice_send', p.p as Record<string, unknown>),
  'claims.insurerRentalCreate': (p) => insuranceDo('insurer_rental_create', p.p as Record<string, unknown>),
  'claims.draftSave': (p) => draftSave(p as never),
  'claims.draftClose': (p) => draftClose(p.id as string, 'discarded'),
  'claims.rentalFormCheck': (p) => staffDo('rental_form_check', { template: p.template, checked: p.checked }, ['/admin/settings/forms', '/admin']),
  'claims.rentalFormRep': (p) => staffDo('rental_form_rep', p.p as Record<string, unknown>, ['/admin/settings/forms']),
  'claims.tollProfileUpsert': (p) => staffDo('toll_profile_upsert', p.p as Record<string, unknown>),
  'claims.tollReadSave': (p) => staffDo('toll_read_save', p.p as Record<string, unknown>),
  'claims.tollReadLine': (p) => staffDo('toll_read_line', p.p as Record<string, unknown>, p.refresh as string[]),
  'claims.tollReadLineAdd': (p) => staffDo('toll_read_line_add', p.p as Record<string, unknown>, p.refresh as string[]),
  'claims.tollReadLineImport': (p) => staffDo('toll_read_line_import', p.p as Record<string, unknown>, p.refresh as string[]),
  'claims.tollReadConfirm': (p) => staffDo('toll_read_confirm', p.p as Record<string, unknown>, p.refresh as string[]),
  'claims.tollReadDiscard': (p) => staffDo('toll_read_discard', p.p as Record<string, unknown>, p.refresh as string[])
};
