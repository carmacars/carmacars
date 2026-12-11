import 'server-only';
import type { PortalFn } from './fns';
import { applicationApprove, applicationCheck, applicationDecline, applicationNote, applicationRequest } from '@/server/actions/applications';
import { companyDocumentCheckCode, companyDocumentFields, companyDocumentFill, companyDocumentLayout, companyDocumentRetry, companyDocumentSave, companyDocumentSendCode, companyDocumentSign } from '@/server/actions/company-documents';
import { partnerAgreementSave } from '@/server/actions/partner-agreements';
import { hireApplicant, hirePreview, sendHireAgreementNow, verifyStaffPay } from '@/server/actions/hiring';
import { deleteGuideSection, guideVersion, moveGuideSection, publishGuide, revertGuideAuto, saveGuideSection, uploadGuideImage } from '@/server/actions/guides';
import { meetingAct, meetingSlots } from '@/server/actions/meetings';
import { staffDo, staffRead } from '@/server/actions/staff-tools';
import { governmentFormEdit } from '@/server/actions/onboarding';

// REQ-842 slice 5: named portal buttons of the people area (academy, hiring, calls, meetings, guides, company documents, forms),
// see ./fns.ts. One line each: the app's name, the website's action. A file the app picked comes as base64 and is made a File here.
const form = (o: Record<string, unknown>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null) f.set(k, typeof v === 'string' ? v : JSON.stringify(v)); return f; };
const image = (p: Record<string, unknown>) => { const f = form({ portal: p.portal, frame: p.frame, alt: p.alt, replaces: p.replaces, width: p.width, height: p.height }); f.set('file', new File([Buffer.from(String(p.data), 'base64')], String(p.name ?? 'screenshot.jpg'), { type: String(p.type ?? 'image/jpeg') })); return f; };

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
  'people.governmentFormEdit': (p) => governmentFormEdit({ fill: p.fill, field: p.field, target: p.target, value: p.value, reason: p.reason, restore: p.restore } as never, (p.paths as string[]) ?? [])
};
