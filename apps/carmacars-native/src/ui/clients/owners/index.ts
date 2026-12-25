import type { ClientComp } from '../types';
import { InviteForm, InviteRecordButton, PasswordLinkButton } from './AccountTools';
import { AddInvestor } from './AddInvestor';
import { Cosigners, InvestmentCountersign } from './LegalActions';
import { LibraryUpload } from './LibraryUpload';
import { SendGenerated, SendToSign, SignRequestList } from './SignRequests';
import { AddOwnerCar } from './AddOwnerCar';
import { AddOwnerForm } from './AddOwnerForm';
import { ApproveStep } from './ApproveStep';
import { CarTermsTable } from './CarTerms';
import { InvoiceActions } from './InvoiceActions';
import { InvoiceEditor } from './InvoiceEditor';
import { SetupEmail } from './SetupEmail';
import { TermsPanel } from './TermsPanel';
import { AppointmentForm, VisitedForm } from './OwnerStageForms';
import { Builder } from './Builder';
import { RecordPayment } from './RecordPayment';
import { PartnerPayoutForm } from './PartnerPayoutForm';
import { AdminPayoutForm } from './AdminPayoutForm';

// REQ-842 slice 5 (owners): the native counterparts of the website's client components in this area, by the
// website's id (module#Export, the id the screen route sends).
export const CLIENTS: Record<string, ClientComp> = {
  'features/admin/AccountTools.tsx#InviteForm': InviteForm,
  'features/admin/AccountTools.tsx#InviteRecordButton': InviteRecordButton,
  'features/admin/AccountTools.tsx#PasswordLinkButton': PasswordLinkButton,
  'features/admin/AddInvestor.tsx#AddInvestor': AddInvestor,
  'features/admin/LegalActions.tsx#Cosigners': Cosigners,
  'features/admin/LegalActions.tsx#InvestmentCountersign': InvestmentCountersign,
  'features/admin/investor-library/LibraryUpload.tsx#LibraryUpload': LibraryUpload,
  'features/manual/SignRequests.tsx#SendGenerated': SendGenerated,
  'features/manual/SignRequests.tsx#SendToSign': SendToSign,
  'features/manual/SignRequests.tsx#SignRequestList': SignRequestList,
  'features/owner-billing/AddOwnerCar.tsx#AddOwnerCar': AddOwnerCar,
  'features/owner-billing/AddOwnerForm.tsx#AddOwnerForm': AddOwnerForm,
  'features/owner-billing/ApproveStep.tsx#ApproveStep': ApproveStep,
  'features/owner-billing/CarTerms.tsx#CarTermsTable': CarTermsTable,
  'features/owner-billing/InvoiceActions.tsx#InvoiceActions': InvoiceActions,
  'features/owner-billing/InvoiceEditor.tsx#OwnerBillingInvoiceEditor': InvoiceEditor,
  'features/owner-billing/SetupEmail.tsx#SetupEmail': SetupEmail,
  'features/owner-billing/TermsPanel.tsx#TermsPanel': TermsPanel,
  'features/owner/OwnerForms.tsx#PayoutForm': AdminPayoutForm,
  'features/owner-stages/OwnerStageForms.tsx#AppointmentForm': AppointmentForm,
  'features/owner-stages/OwnerStageForms.tsx#VisitedForm': VisitedForm,
  'features/partner-invoices/Builder.tsx#Builder': Builder,
  'features/partner-invoices/RecordPayment.tsx#RecordPayment': RecordPayment,
  'features/supply/PartnerPayoutForm.tsx#PartnerPayoutForm': PartnerPayoutForm
};
