import { HandoverCompare } from './compare';
import { InPersonList } from './InPersonList';
import { createElement } from 'react';
import type { ClientComp } from '../types';
import { ToolPane, ToolsProvider } from './parts';
import { BookingReview } from './review';
import { BookingVersions, ClaimBanner, ClaimGate, DriverLinks, Milestones, ProposeChange, RequestClaim, RequestMail } from './changes';
import { Availability, CarPicker, InviteLinkMaker, RideshareStaffForm } from './more-1131';
import { AgreementActions, AgreementEditAll, AgreementWording, BlindSpotBoxesForm, DisputePack, MarkSignedFromScreenshot, MissingFields, SendSigningLink } from './agreements';
import { CallExtras, CheckTools, EmailRenter, EvidenceUpload, NoteRemove, RenterEdit, RenterMerge, RenterMerges, StaffDocUpload } from './people';
import { HandoverOneScreen, LateReturnDecide, SignNow } from './handover';
import { BookingFiles } from './files';
import { Checklist } from './checklist';

// REQ-842 slice 2: the native counterparts of the website's client components in this area, by the website's id
// (module#Export, the id the screen route sends): the Admin booking page and its sub pages.
export const CLIENTS: Record<string, ClientComp> = {
  'features/admin/BookingReview.tsx#BookingReview': BookingReview,
  'features/admin/BookingChanges.tsx#DriverLinks': DriverLinks,
  'features/admin/BookingChanges.tsx#ProposeChange': ProposeChange,
  'features/offers/RequestClaim.tsx#ClaimBanner': ClaimBanner,
  'features/offers/RequestClaim.tsx#ClaimGate': ClaimGate,
  'features/offers/RequestClaim.tsx#RequestClaim': RequestClaim,
  'features/offers/RequestClaim.tsx#RequestMail': RequestMail,
  // REQ-1131: website parts that had no phone counterpart
  'features/rideshare/RideshareStaffForm.tsx#RideshareStaffForm': RideshareStaffForm,
  'features/partners-section/InviteLinkMaker.tsx#InviteLinkMaker': InviteLinkMaker,
  'features/car-picker/CarPicker.tsx#CarPicker': CarPicker,
  'features/vehicles/Availability.tsx#Availability': Availability,
  'components/portal-ui/Milestones.tsx#Milestones': Milestones,
  'features/request-history/BookingVersions.tsx#BookingVersions': BookingVersions,
  'features/agreements/AgreementActions.tsx#AgreementActions': AgreementActions,
  'features/agreements/AgreementActions.tsx#AgreementEditAll': AgreementEditAll,
  'features/agreements/AgreementActions.tsx#MarkSignedFromScreenshot': MarkSignedFromScreenshot,
  'features/agreements/AgreementActions.tsx#MissingFields': MissingFields,
  'features/agreements/AgreementWording.tsx#AgreementWording': AgreementWording,
  'features/agreements/BlindSpotBoxesForm.tsx#BlindSpotBoxesForm': BlindSpotBoxesForm,
  'features/admin/MoreMenu.tsx#ToolPane': ({ p, kids }) => createElement(ToolPane, { id: String(p.id) }, kids),
  'features/admin/MoreMenu.tsx#ToolsProvider': ({ kids }) => createElement(ToolsProvider, null, kids),
  'features/disputes/DisputePack.tsx#DisputePack': DisputePack,
  'features/handover/SendSigningLink.tsx#SendSigningLink': SendSigningLink,
  'features/handover/HandoverOneScreen.tsx#HandoverOneScreen': HandoverOneScreen,
  'features/handover/HandoverCompare.tsx#HandoverCompare': HandoverCompare,
  'features/handover/LateReturnChoice.tsx#LateReturnDecide': LateReturnDecide,
  'features/fee-evidence/EvidenceUpload.tsx#EvidenceUpload': EvidenceUpload,
  'features/admin/StaffDocUpload.tsx#StaffDocUpload': StaffDocUpload,
  'features/money/RenterEdit.tsx#RenterEdit': RenterEdit,
  'features/money/RenterMerge.tsx#RenterMerge': RenterMerge,
  'features/money/RenterMerge.tsx#RenterMerges': RenterMerges,
  'features/messages/EmailRenter.tsx#EmailRenter': EmailRenter,
  'features/activity/NoteRemove.tsx#NoteRemove': NoteRemove,
  'features/activity/CallExtras.tsx#CallExtras': CallExtras,
  'features/deposit-review/CheckTools.tsx#CheckTools': CheckTools,
  'features/booking-files/BookingFiles.tsx#BookingFiles': BookingFiles,
  'features/field/Checklist.tsx#Checklist': Checklist,
  'features/handover/SignNow.tsx#SignNow': SignNow,
  'features/kiosk/InPersonList.tsx#InPersonList': InPersonList
};
