import 'server-only';
import type { PortalFn } from './fns';
import { applicationApprove, applicationCheck, applicationDecline, applicationNote, applicationRequest } from '@/server/actions/applications';
import { companyDocumentCheckCode, companyDocumentFields, companyDocumentFill, companyDocumentLayout, companyDocumentRetry, companyDocumentSave, companyDocumentSendCode, companyDocumentSign } from '@/server/actions/company-documents';
import { pdfSignLayout, pdfSignSigners, pdfSignStep, pdfSignUpload } from '@/server/actions/pdf-sign';
import type { SignPortal } from '@/features/pdf-sign/model';
import { signFile } from '@/server/pdf-sign';
import { partnerAgreementSave } from '@/server/actions/partner-agreements';
import { hireApplicant, hirePreview, sendHireAgreementNow, verifyStaffPay } from '@/server/actions/hiring';
import { deleteGuideSection, guideVersion, moveGuideSection, publishGuide, revertGuideAuto, saveGuideSection, uploadGuideImage } from '@/server/actions/guides';
import { meetingAct, meetingSlots } from '@/server/actions/meetings';
import { governmentFormEdit } from '@/server/actions/onboarding';
import { uploadGuidePdf } from '@/server/actions/guides';
import { staffDo, staffRead, uploadFormTemplate } from '@/server/actions/staff-tools';
import { esignCheckCode, esignSaved, esignSendCode, esignSetMobile, esignStart, esignStep, esignUseSaved } from '@/server/actions/esign';
import { currentUser } from '@/server/portal/data';
import { door, sessionAal } from '@/server/door';
import { guideFor, isGuidePortal } from '@/server/guides';
import { storage } from '@/integrations/storage';
import { FNS as claims, isStaff } from './fns-claims';

// REQ-842 slice 5: named portal buttons of the people area (academy, hiring, calls, meetings, guides, company documents, forms),
// see ./fns.ts. One line each: the app's name, the website's action. A file the app picked comes as base64 and is made a File here.
// a file part ({ name, type, b64 }, web/src/server/mobile/portal/upload.ts) becomes the File the website's form sends
type Part = { name: string; type: string; b64: string };
const isPart = (v: unknown): v is Part => !!v && typeof v === 'object' && typeof (v as Part).b64 === 'string';
const form = (o: Record<string, unknown>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null) f.set(k, isPart(v) ? new File([Buffer.from(v.b64, 'base64')], v.name, { type: v.type }) : typeof v === 'string' ? v : JSON.stringify(v)); return f; };
const image = (p: Record<string, unknown>) => { const f = form({ portal: p.portal, frame: p.frame, alt: p.alt, replaces: p.replaces, width: p.width, height: p.height }); f.set('file', new File([Buffer.from(String(p.data), 'base64')], String(p.name ?? 'screenshot.jpg'), { type: String(p.type ?? 'image/jpeg') })); return f; };

// The website's own routes, run inside the app's call (the website reads them with the browser's cookie): the calls'
// token, presence and live lists, and the PDFs the pages open. Their own sign-in and database checks apply.
const json = (body: unknown) => new Request('https://app.invalid/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const answer = async (r: Response) => { const j = (await r.json().catch(() => null)) as Record<string, unknown> | null; return r.ok && j && !j.error ? { ok: true, data: j } : { ok: false, code: 'refused', message: String(j?.error ?? 'The call could not be opened') }; };
const id = (m: RegExpMatchArray) => ({ params: Promise.resolve({ id: m[1]!, version: m[1]! }) });
// REQ-1339: a PDF sent for signature, in whichever portal its sender works (the database checks they may see it)
const SIGN_SOURCE = /^\/(admin|staff|owner)\/send-to-sign\/([0-9a-f-]{36})\/source$/;
const PDF_ROUTES: Array<[RegExp, (m: RegExpMatchArray) => Promise<Response>]> = [
  [SIGN_SOURCE, (m) => signFile(m[1] as SignPortal, m[2]!, 'source')],
  [/^\/admin\/company-documents\/source\/([0-9a-f-]{36})$/, async (m) => (await import('@/app/admin/company-documents/source/[version]/route')).GET(new Request('https://app.invalid/'), id(m) as never)],
  [/^\/admin\/partner-agreements\/pdf\/([0-9a-f-]{36})$/, async (m) => (await import('@/app/admin/partner-agreements/pdf/[version]/route')).GET(new Request('https://app.invalid/'), id(m) as never)],
  [/^\/owner\/documents\/forms\/([0-9a-f-]{36})\/template$/, async (m) => (await import('@/app/owner/documents/forms/[id]/template/route')).GET(new Request('https://app.invalid/'), id(m) as never)],
  [/^\/admin\/government-forms\/([0-9a-f-]{36})\/template$/, async (m) => (await import('@/app/admin/government-forms/[id]/template/route')).GET(new Request('https://app.invalid/'), id(m) as never)],
  [/^\/staff\/government-forms\/([0-9a-f-]{36})\/template$/, async (m) => (await import('@/app/staff/government-forms/[id]/template/route')).GET(new Request('https://app.invalid/'), id(m) as never)],
  [/^\/api\/staff\/form-template\/([0-9a-f-]{36})$/, async (m) => (await import('@/app/api/staff/form-template/[id]/route')).GET(new Request('https://app.invalid/'), id(m) as never)]
];
const pdfBytes = async (path: unknown): Promise<Uint8Array | null> => {
  for (const [re, run] of PDF_ROUTES) { const m = String(path ?? '').match(re); if (m) { const r = await run(m); return r.ok ? new Uint8Array(await r.arrayBuffer()) : null; } }
  return null;
};
const NO_PDF = { ok: false, code: 'not_found', message: 'The PDF could not be opened.' };
const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64');
// the text of each page as pdf.js gives it (what PdfLayoutEditor and PartnerFields read in the browser), and a scan's pages as
// their JPEG (claims.pdfRead), for the vision model
const pdfText = async (p: Record<string, unknown>) => {
  if (!SIGN_SOURCE.test(String(p.path ?? '')) && !(await isStaff())) return { ok: false, code: 'forbidden', message: 'Only staff can read this file.' };
  const bytes = await pdfBytes(p.path);
  if (!bytes) return NO_PDF;
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, disableFontFace: true, useWorkerFetch: false, verbosity: 0 }).promise;
  const pages: Array<{ page: number; width: number; height: number; items: Array<{ str?: string; transform?: number[]; width?: number; height?: number }> }> = [];
  for (let n = 1; n <= Math.min(doc.numPages, 60); n++) {
    const pg = await doc.getPage(n); const vp = pg.getViewport({ scale: 1 }); const tc = await pg.getTextContent();
    pages.push({ page: n, width: vp.width, height: vp.height, items: (tc.items as Array<{ str?: string; transform?: number[]; width?: number; height?: number }>).filter((i) => i.str && i.transform).map((i) => ({ str: i.str, transform: i.transform, width: i.width, height: i.height })) });
  }
  const chars = pages.reduce((k, pg) => k + pg.items.reduce((c, i) => c + (i.str ?? '').trim().length, 0), 0);
  const scan = chars > 20 || !p.scans ? null : ((await claims['claims.pdfRead']!({ file: { b64: b64(bytes) }, maxPages: 12 })) as { data?: { scans?: Array<string | null> } }).data?.scans ?? [];
  return { ok: true, data: { numPages: doc.numPages, pages, scans: scan } };
};
// the official form filled exactly as the website fills it in the browser (features/official-forms/fill.ts)
const filled = async (bytes: Uint8Array | null, values: Record<string, string | null>, map: Record<string, unknown>) => {
  if (!bytes) return NO_PDF;
  const { fillPdf } = await import('@/features/official-forms/fill');
  const out = await fillPdf(bytes, values, map as never);
  return { ok: true, data: { b64: b64(out.bytes), filled: out.filled, missing: out.missing, byHand: out.byHand, xfaOnly: out.xfaOnly } };
};
const formPreview = async (p: Record<string, unknown>) => {
  const v = await staffRead<{ values: Record<string, string | null>; field_map: Record<string, unknown> }>('form_template_preview', { template: p.template, vehicle: p.vehicle, field_map: p.field_map });
  if (!v.ok) return v;
  const r = await filled(await pdfBytes(`/api/staff/form-template/${String(p.template)}`), v.data.values, v.data.field_map);
  return r.ok && 'data' in r ? { ok: true, data: { ...r.data, values: v.data.values, field_map: v.data.field_map } } : r;
};
// the website reads the fields of the chosen PDF in the browser, then uploads it with them
const formUpload = async (p: Record<string, unknown>) => {
  const f = p.file as Part;
  const { readFields } = await import('@/features/official-forms/fill');
  const { fields, pages } = await readFields(new Uint8Array(Buffer.from(f.b64, 'base64'))).catch(() => ({ fields: [], pages: 0 }));
  if (!fields.length) return { ok: false, code: 'invalid', message: 'This PDF has no fillable fields. Download the fillable version of the form from ServiceOntario and upload that one.' };
  const r = await uploadFormTemplate(form({ file: f, form_code: p.form_code, fields, page_count: String(pages) }));
  return r.ok ? { ok: true, data: { fields: fields.length, pages } } : r;
};
// the lesson video plays from a short signed link (the website plays /api/academy/video with its cookie; the same check)
const lessonVideo = async (p: Record<string, unknown>) => {
  const user = await currentUser();
  if (!user || !/^[0-9a-f-]{36}$/.test(String(p.lesson))) return { ok: false, code: 'refused', message: 'Sign in first.' };
  const k = await door<{ lessons: Array<{ video: { path: string; mime: string } | null }> }>(user.id, 'ops_read', 'academy_videos', { lesson: p.lesson }, await sessionAal()).catch(() => null);
  const v = k?.lessons[0]?.video;
  if (!v) return { ok: false, code: 'not_found', message: 'No video yet.' };
  return { ok: true, data: { url: await (await storage()).signedDownloadUrl('documents', v.path, 300), mime: v.mime } };
};
const guideRead = async (p: Record<string, unknown>) => {
  const user = await currentUser();
  const portal = String(p.portal ?? '');
  if (!user || !isGuidePortal(portal)) return { ok: false, code: 'refused', message: 'Unknown guide.' };
  return guideFor(user, portal, false).then((data) => ({ ok: true, data }), () => ({ ok: false, code: 'refused', message: 'This guide is for the people of that portal' }));
};
type Ctx = Parameters<typeof esignStart>[0];

export const FNS: Record<string, PortalFn> = {
  'people.academyVideos': (p) => staffRead('academy_videos' as never, p),
  'people.applicationApprove': (p) => applicationApprove(p.id as string),
  'people.applicationRequest': (p) => applicationRequest(p.id as string, p.items as string[], p.message as string),
  'people.applicationDecline': (p) => applicationDecline(p.id as string, p.reason as string),
  'people.applicationCheck': (p) => applicationCheck(p.id as string, p.check as string, p.status as string, p.note as string),
  'people.applicationNote': (p) => applicationNote(p.id as string, p.body as string),
  'people.companyDocumentFields': (p) => companyDocumentFields(p.document as string, p.version as string, p.fields as Record<string, string>),
  'people.companyDocumentRetry': (p) => companyDocumentRetry(p.document as string, p.version as string, p.what as 'send' | 'signed_copy'),
  'people.companyDocumentSendCode': (p) => companyDocumentSendCode(p.request as string, p.email as string),
  'people.companyDocumentCheckCode': (p) => companyDocumentCheckCode(p.request as string, p.email as string, p.code as string),
  'people.companyDocumentSign': (p) => companyDocumentSign({ document: p.document, version: p.version, request: p.request, sha: p.sha, acknowledged: p.acknowledged, personalEmail: p.personalEmail } as never, p.input as never),
  'people.companyDocumentFill': (p) => companyDocumentFill(p as never),
  'people.companyDocumentSave': (p) => companyDocumentSave(form(p)),
  'people.companyDocumentLayout': (p) => companyDocumentLayout(p.document as string, p.version as string, p.layout as string, p.send as boolean),
  'people.partnerAgreementSave': (p) => partnerAgreementSave(p as never),
  'people.hirePreview': (p) => hirePreview(p.id as string, (p.function as string | null) ?? null),
  'people.hireApplicant': (p) => hireApplicant(p as never),
  'people.sendHireAgreementNow': (p) => sendHireAgreementNow(p.id as string),
  'people.verifyStaffPay': (p) => verifyStaffPay(p.id as string, p.payout as string, p.method as string),
  'people.publishGuide': (p) => publishGuide(p.portal as string),
  'people.moveGuideSection': (p) => moveGuideSection(p.portal as string, p.id as string, p.dir as 'up' | 'down'),
  'people.deleteGuideSection': (p) => deleteGuideSection(p.portal as string, p.id as string),
  'people.guideVersion': (p) => guideVersion(p.section as string, p.version as number, p.published as boolean),
  'people.revertGuideAuto': (p) => revertGuideAuto(p.portal as string, p.section as string),
  'people.saveGuideSection': (p) => saveGuideSection(p as never),
  'people.uploadGuideImage': (p) => uploadGuideImage(image(p)),
  'people.meetingAct': (p) => meetingAct(p.action as string, p.p as Record<string, unknown>),
  'people.meetingSlots': (p) => meetingSlots(p as never),
  'people.formTemplateMap': (p) => staffDo('form_template_map', { template: p.template, field_map: p.field_map, verify: p.verify, note: p.note }, p.refresh as string[]),
  'people.callToken': async (p) => answer(await (await import('@/app/api/calls/token/route')).POST(json(p))),
  'people.callPresence': async (p) => answer(await (await import('@/app/api/calls/presence/route')).POST(json(p))),
  'people.callLive': async (p) => answer(await (await import('@/app/api/calls/live/route')).GET(new Request(`https://app.invalid/api/calls/live?room=${encodeURIComponent(String(p.room ?? ''))}`))),
  'people.pdfFile': async (p) => { const b = await pdfBytes(p.path); return b ? { ok: true, data: { b64: b64(b) } } : NO_PDF; },
  'people.pdfText': (p) => pdfText(p),
  'people.pdfSignUpload': (p) => pdfSignUpload(form(p)),
  'people.pdfSignSigners': (p) => pdfSignSigners(p.portal as SignPortal, p.id as string, p.signers as never),
  'people.pdfSignLayout': (p) => pdfSignLayout(p.portal as SignPortal, p.id as string, p.layout as string, p.send as boolean),
  'people.pdfSignStep': (p) => pdfSignStep(p.portal as SignPortal, p.id as string, p.step as 'remind' | 'void'),
  'people.officialFill': async (p) => filled(await pdfBytes(p.path), p.values as Record<string, string | null>, p.map as Record<string, unknown>),
  'people.formTemplatePreview': (p) => formPreview(p),
  'people.uploadFormTemplate': (p) => formUpload(p),
  'people.uploadGuidePdf': (p) => uploadGuidePdf(form({ portal: p.portal, version: p.version, file: p.file })),
  'people.lessonVideo': (p) => lessonVideo(p),
  'people.guideRead': (p) => guideRead(p),
  'people.esignStart': (p) => esignStart(p.ctx as Ctx),
  'people.esignSaved': (p) => esignSaved(p.ctx as Ctx, p.session as string),
  'people.esignSendCode': (p) => esignSendCode(p.ctx as Ctx, p.session as string, p.channel as 'sms' | 'email'),
  'people.esignCheckCode': (p) => esignCheckCode(p.ctx as Ctx, p.session as string, p.code as string),
  'people.esignStep': (p) => esignStep(p.ctx as Ctx, p.session as string, p.step as never),
  'people.esignUseSaved': (p) => esignUseSaved(p.ctx as Ctx, p.session as string, p.part as 'initials' | 'signature'),
  'people.esignSetMobile': (p) => esignSetMobile(p.ctx as Ctx, p.session as string, p.phone as string),
  'people.governmentFormEdit': (p) => governmentFormEdit({ fill: p.fill, field: p.field, target: p.target, value: p.value, reason: p.reason, restore: p.restore } as never, (p.paths as string[]) ?? [])
};
