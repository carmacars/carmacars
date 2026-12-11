import type { ClientComp } from '../types';
import { Pop, TodoAreas } from './areas';
import { SpecsConfirm, TrimPick } from './car-facts';
import { DocumentReview } from './doc-review';
import { InsurerBulk, InsurerConfirm } from './insurer';
import { ManualPaymentForm, ManualPaymentList, PaperSignatureForm, PaperSignatureList } from './manual';
import { FirstLastPaid, TermsAgreed } from './owner-money';
import { ReturnedButton } from './returned';
import { UsageAllow } from './usage';

// REQ-842 slice 2: the native counterparts of the website's client components in this area, by the website's id
// (module#Export, the id the screen route sends). Admin To do, Overview and Staff tasks.
export const CLIENTS: Record<string, ClientComp> = {
  'features/admin/todo/TodoAreas.tsx#TodoAreas': TodoAreas,
  'features/admin/todo/Pop.tsx#Pop': Pop,
  'features/admin/todo/CarFacts.tsx#SpecsConfirm': SpecsConfirm,
  'features/admin/todo/CarFacts.tsx#TrimPick': TrimPick,
  'features/usage/UsageAllow.tsx#UsageAllow': UsageAllow,
  'features/admin/InsurerConfirm.tsx#InsurerConfirm': InsurerConfirm,
  'features/admin/InsurerConfirm.tsx#InsurerBulk': InsurerBulk,
  'features/admin/OwnerMoneyPrompts.tsx#FirstLastPaid': FirstLastPaid,
  'features/admin/OwnerMoneyPrompts.tsx#TermsAgreed': TermsAgreed,
  'features/admin/DocumentReview.tsx#DocumentReview': DocumentReview,
  'features/manual/ManualRecords.tsx#ManualPaymentForm': ManualPaymentForm,
  'features/manual/ManualRecords.tsx#PaperSignatureForm': PaperSignatureForm,
  'features/manual/ManualRecords.tsx#ManualPaymentList': ManualPaymentList,
  'features/manual/ManualRecords.tsx#PaperSignatureList': PaperSignatureList,
  'features/handover/ReturnedButton.tsx#ReturnedButton': ReturnedButton
};
