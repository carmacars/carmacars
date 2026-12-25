import type { ClientComp } from '../types';
import { LessonPreview } from './LessonPreview';
import { RenderAllVideos } from './LessonVideo';
import { Study } from './Study';
import { Practice } from './Practice';
import { ApplicationChecks, ApplicationDecision, ApplicationNotes } from './ApplicationActions';
import { CompanyDocFields, CompanyDocFill, CompanyDocRetry, CompanyDocSign } from './CompanyDocSign';
import { CompanyDocUpload } from './CompanyDocUpload';
import { PartnerFields } from './PartnerFields';
import { PdfLayoutEditor } from './PdfLayoutEditor';
import { PdfSignNew, PdfSignSigners, PdfSignSteps } from './PdfSign';
import { CallRoom } from './CallRoom';
import { Hire } from './Hire';
import { Rubric } from './Rubric';
import { WatchAll } from './WatchAll';
import { GuideSeen, GuideTools } from './GuideClient';
import { GuideEditor } from './GuideEditor';
import { MeetingsDesk } from './MeetingsDesk';
import { OfficialForm } from './OfficialForm';
import { OfficialForms } from './OfficialForms';
import { GovFormEditor, GovFormVersions } from './GovFormEditor';
import { PackageSignForm } from './PackageSignForm';

// REQ-842 slice 5 (Admin rest): the native counterparts of the website's client components in this area, by the
// website's id (module#Export, the id the screen route sends).
export const CLIENTS: Record<string, ClientComp> = {
  'features/academy/LessonPreview.tsx#LessonPreview': LessonPreview,
  'features/academy/LessonVideo.tsx#RenderAllVideos': RenderAllVideos,
  'features/academy/Study.tsx#Study': Study,
  'features/academy/practice/Practice.tsx#Practice': Practice,
  'features/admin/ApplicationActions.tsx#ApplicationChecks': ApplicationChecks,
  'features/admin/ApplicationActions.tsx#ApplicationDecision': ApplicationDecision,
  'features/admin/ApplicationActions.tsx#ApplicationNotes': ApplicationNotes,
  'features/admin/company-documents/CompanyDocSign.tsx#CompanyDocFields': CompanyDocFields,
  'features/admin/company-documents/CompanyDocSign.tsx#CompanyDocFill': CompanyDocFill,
  'features/admin/company-documents/CompanyDocSign.tsx#CompanyDocRetry': CompanyDocRetry,
  'features/admin/company-documents/CompanyDocSign.tsx#CompanyDocSign': CompanyDocSign,
  'features/admin/company-documents/CompanyDocUpload.tsx#CompanyDocUpload': CompanyDocUpload,
  'features/admin/company-documents/PartnerFields.tsx#PartnerFields': PartnerFields,
  'features/admin/company-documents/PdfLayoutEditor.tsx#PdfLayoutEditor': PdfLayoutEditor,
  'features/pdf-sign/PdfSignNew.tsx#PdfSignNew': PdfSignNew,
  'features/pdf-sign/PdfSignEdit.tsx#PdfSignSigners': PdfSignSigners,
  'features/pdf-sign/PdfSignEdit.tsx#PdfSignSteps': PdfSignSteps,
  'features/calls/CallRoom.tsx#CallRoom': CallRoom,
  'features/careers/admin/Hire.tsx#Hire': Hire,
  'features/careers/admin/Rubric.tsx#Rubric': Rubric,
  'features/careers/admin/WatchAll.tsx#WatchAll': WatchAll,
  'features/guides/GuideClient.tsx#GuideSeen': GuideSeen,
  'features/guides/GuideClient.tsx#GuideTools': GuideTools,
  'features/guides/GuideEditor.tsx#GuideEditor': GuideEditor,
  'features/meetings/MeetingsDesk.tsx#MeetingsDesk': MeetingsDesk,
  'features/official-forms/OfficialForm.tsx#OfficialForm': OfficialForm,
  'features/official-forms/OfficialForms.tsx#OfficialForms': OfficialForms,
  'features/onboarding/GovFormEditor.tsx#GovFormEditor': GovFormEditor,
  'features/onboarding/GovFormEditor.tsx#GovFormVersions': GovFormVersions,
  'features/signing/PackageSignForm.tsx#PackageSignForm': PackageSignForm
};
