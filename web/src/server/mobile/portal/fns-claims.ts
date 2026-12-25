import 'server-only';
import { pdfLines } from '@/features/tolls/pdf-lines';
import type { PortalFn } from './fns';
import { currentUser } from '@/server/portal/data';
import { rolesOf } from '@/server/door';
import { uploadAdminDocument } from '@/server/actions/admin-portal';
import { financeFeedSync } from '@/server/actions/finance';
import { releaseCustomerTracker } from '@/server/actions/tracker-customer-admin';
import { payIdentityReveal, spendDo } from '@/server/actions/field-work';
import { insuranceDo, insuranceFaxInfo, insuranceFaxMarked, insuranceParse } from '@/server/actions/insurance';
import { offersDo } from '@/server/actions/offers';
import { logExpense, receiptInboxPhoto, saveSupplierQuote } from '@/server/actions/ops-uploads';
import { staffDo, staffRead, uploadNotice, uploadRentalForm, uploadRentalSignature } from '@/server/actions/staff-tools';
import { draftClose, draftSave } from '@/server/actions/supply';

// REQ-842 slice 5: named portal buttons of the claims area (see ./fns.ts). One line each: the app's name, the website's action.
// A file arrives as { name, type, b64 } (the app has no multipart route for portal buttons): file() makes the form field the action reads.
type Pic = { name: string; type: string; b64: string };
const file = (x: unknown) => { const f = x as Pic; return new File([Buffer.from(f.b64, 'base64')], f.name, { type: f.type }); };
const form = (p: Record<string, unknown>) => { const fd = new FormData(); fd.set('file', file(p.file)); for (const [k, v] of Object.entries(p)) if (k !== 'file') fd.set(k, String(v)); return fd; };
const vision = async (p: Record<string, unknown>) => (await (await import('@/app/api/staff/vision/route')).POST(new Request('https://app.invalid/api/staff/vision', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(p) }))).json();

// 1) A file the app cannot fetch itself (the website's routes read the browser's cookie; a bearer token is only read in /api/m/v1):
// the same route handler runs inside the app's call, so its own sign-in and database checks apply, and the bytes come back as { name, type, b64 }.
const FILE_ROUTES: Array<[RegExp, (m: RegExpMatchArray, req: Request) => Promise<Response>]> = [
  [/^\/api\/staff\/rental-form\/([0-9a-f-]{36})(\?insurer=1)?$/, async (m, req) => (await import('@/app/api/staff/rental-form/[id]/route')).GET(req, { params: Promise.resolve({ id: m[1]! }) })],
  [/^\/api\/staff\/toll-read\/([0-9a-f-]{36})\/file$/, async (m, req) => (await import('@/app/api/staff/toll-read/[id]/file/route')).GET(req, { params: Promise.resolve({ id: m[1]! }) })],
  [/^\/files\/(insurer_invoice)\/([^/?]+?)(\?download=1)?$/, async (m, req) => (await import('@/app/files/[kind]/[key]/route')).GET(req, { params: Promise.resolve({ kind: m[1]!, key: m[2]! }) })]
];
const fetchFile = async (p: Record<string, unknown>) => {
  const path = String(p.path ?? '');
  for (const [re, run] of FILE_ROUTES) {
    const m = path.match(re);
    if (!m) continue;
    const r = await run(m, new Request(`https://app.invalid${path}`));
    if (!r.ok) return { ok: false, code: 'not_found', message: 'The file could not be opened.' };
    const cd = r.headers.get('content-disposition') ?? '';
    const name = cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i)?.[1] ?? path.split('/').pop() ?? 'file';
    return { ok: true, data: { name: decodeURIComponent(name), type: r.headers.get('content-type') ?? 'application/octet-stream', b64: Buffer.from(await r.arrayBuffer()).toString('base64') } };
  }
  return { ok: false, code: 'invalid', message: 'Unknown file.' };
};

// 2) PDF text, as the website reads it in the browser: the same pdfLines (features/tolls/pdf-lines.ts) on the server's pdf.js. A page with no text (a scan) comes back as its embedded JPEG, which the app sends to the vision model.
// Staff only: the website reads these PDFs in a staff page, so the app's step answers no one else.
export async function isStaff(): Promise<boolean> {
  const u = await currentUser();
  if (!u) return false;
  const r = await rolesOf(u.id);
  return Boolean(r.admin || r.va || r.field || r.staff);
}
const pdfRead = async (p: Record<string, unknown>) => {
  if (!(await isStaff())) return { ok: false, code: 'forbidden', message: 'Only staff can read this file.' };
  const f = p.file as { b64: string };
  const bytes = new Uint8Array(Buffer.from(f.b64, 'base64'));
  const maxPages = Math.max(1, Math.min(40, Number(p.maxPages) || 40));
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, disableFontFace: true, useWorkerFetch: false, verbosity: 0 }).promise;
  const { lines, chars } = await pdfLines(doc, maxPages);
  const pages = Math.min(doc.numPages, maxPages);
  const scans: Array<string | null> = [];
  if (chars < 80) {
    const { PDFDocument, PDFName, PDFDict, PDFRawStream } = await import('pdf-lib');
    const pd = await PDFDocument.load(bytes, { ignoreEncryption: true });
    for (const page of pd.getPages().slice(0, pages)) {
      let best: Uint8Array | null = null;
      const xo = page.node.Resources()?.lookupMaybe(PDFName.of('XObject'), PDFDict);
      for (const [, ref] of xo?.entries() ?? []) {
        const s = pd.context.lookup(ref);
        if (!(s instanceof PDFRawStream) || s.dict.get(PDFName.of('Subtype')) !== PDFName.of('Image')) continue;
        const flt = s.dict.get(PDFName.of('Filter'));
        if (flt !== PDFName.of('DCTDecode') && !String(flt).includes('DCTDecode')) continue;
        if (!best || s.contents.length > best.length) best = s.contents;
      }
      scans.push(best && best.length < 3_300_000 ? Buffer.from(best).toString('base64') : null);
    }
  }
  return { ok: true, data: { lines, chars, pages: doc.numPages, scans } };
};

export const FNS: Record<string, PortalFn> = {
  // REQ-1131: a line of a company claim (ClaimItemForm), its file optional
  'claims.claimItem': async (p) => { const fd = new FormData(); fd.set('item', JSON.stringify(p.item)); if (p.file) fd.set('file', file(p.file)); return (await import('@/server/actions/money-edits')).claimItem(fd); },
  'claims.uploadAdminDocument': (p) => uploadAdminDocument(form(p)),
  'claims.uploadNotice': (p) => uploadNotice(form(p)),
  'claims.uploadRentalForm': (p) => uploadRentalForm(form(p)),
  'claims.uploadRentalSignature': (p) => uploadRentalSignature(form(p)),
  'claims.logExpense': (p) => { const fd = new FormData(); (p.photos as unknown[]).forEach((x) => fd.append('photos', file(x))); fd.set('expense', JSON.stringify(p.expense)); return logExpense(fd); },
  // REQ-1340: a supplier's quote, its file optional
  'claims.supplierQuote': (p) => { const fd = new FormData(); fd.set('quote', JSON.stringify(p.quote)); fd.set('source', String(p.source ?? 'manual')); if (p.file) fd.set('file', file(p.file)); return saveSupplierQuote(fd); },
  'claims.vision': (p) => vision(p),
  'claims.fetchFile': (p) => fetchFile(p),
  'claims.pdfRead': (p) => pdfRead(p),
  'claims.expenseContext': () => staffRead('expense_context'),
  'claims.tollReadContext': () => staffRead('toll_read_context'),
  'claims.financeFeedSync': () => financeFeedSync(),
  'claims.releaseCustomerTracker': (p) => releaseCustomerTracker(p.id as string),
  'claims.receiptInboxPhoto': (p) => receiptInboxPhoto(p.id as string),
  // REQ-976: the website's Record a payment, its receipt optional
  'claims.recordPayment': async (p) => { const fd = new FormData(); fd.set('payment', JSON.stringify(p.payment)); if (p.proof) fd.set('proof', file(p.proof)); return (await import('@/server/actions/money-edits')).recordPayment(fd); },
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
