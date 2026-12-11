import type { ClientComp } from '../types';
import { DailyCheck } from './DailyCheck';
import { PhotoReview } from './PhotoReview';
import { QueueLive } from './QueueLive';
import { QuoteForm } from './QuoteForm';
import { TuroImport } from './TuroImport';
import { VerifyUpload } from './VerifyUpload';
import { AskCommission, CopyLink as OwnerCopyLink, InviteOwner } from './SalesOwnersClient';
import { AddSalesperson } from './AddSalesperson';
import { CopyLink as RecruitCopyLink } from './CopyLink';
import { StartListing } from './StartListing';

// REQ-844 slice 3 (staff roles): native counterparts of this area's website client components, by the website's id.
export const CLIENTS: Record<string, ClientComp> = {
  'features/va/DailyCheck.tsx#DailyCheck': DailyCheck,
  'features/va/PhotoReview.tsx#PhotoReview': PhotoReview,
  'features/va/QueueLive.tsx#QueueLive': QueueLive,
  'features/va/QuoteForm.tsx#QuoteForm': QuoteForm,
  'features/va/TuroImport.tsx#TuroImport': TuroImport,
  'features/va/VerifyUpload.tsx#VerifyUpload': VerifyUpload,
  'features/sales/SalesOwnersClient.tsx#AskCommission': AskCommission,
  'features/sales/SalesOwnersClient.tsx#CopyLink': OwnerCopyLink,
  'features/sales/SalesOwnersClient.tsx#InviteOwner': InviteOwner,
  'features/team/AddSalesperson.tsx#AddSalesperson': AddSalesperson,
  'features/staff-recruits/CopyLink.tsx#CopyLink': RecruitCopyLink,
  'features/listing/StartListing.tsx#StartListing': StartListing
};
