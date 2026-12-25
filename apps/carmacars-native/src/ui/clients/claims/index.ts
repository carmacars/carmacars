import type { ClientComp } from '../types';
import { DateRangePicker } from './DateRangePicker';
import { TollAttach, TollEntry } from './TollEntry';
import { TollImport } from './TollImport';
import { RentalForms } from './RentalForms';
import { ExpenseCapture } from './ExpenseCapture';
import { PayIdentityPanel, ReimbursementsPanel, SpendingPanel } from './FinancePanels';
import { BankImport } from './BankImport';
import { BookingInvoiceGo } from './BookingInvoiceGo';
import { FeedSync } from './FeedSync';
import { QuickPayment } from './QuickPayment';
import { FaxVersion } from './FaxVersion';
import { InvoiceEditor } from './InvoiceEditor';
import { NewInsuranceRental } from './NewInsuranceRental';
import { ProfileList } from './Profiles';
import { ReleaseButton } from './ReleaseButton';
import { SupplierQuoteForm } from './SupplierQuoteForm';
import { TollReader } from './TollReader';
import { TollReview } from './TollReview';

// REQ-842 slice 5 (Admin rest): the native counterparts of the website's client components in this area, by the
// website's id (module#Export, the id the screen route sends).
export const CLIENTS: Record<string, ClientComp> = {
  'components/DateRangePicker.tsx#DateRangePicker': DateRangePicker,
  'features/admin/TollEntry.tsx#TollEntry': TollEntry,
  'features/admin/TollEntry.tsx#TollAttach': TollAttach,
  'features/admin/TollImport.tsx#TollImport': TollImport,
  'features/blindspot/RentalForms.tsx#RentalForms': RentalForms,
  'features/expenses/ExpenseCapture.tsx#ExpenseCapture': ExpenseCapture,
  'features/field-portal/FinancePanels.tsx#SpendingPanel': SpendingPanel,
  'features/field-portal/FinancePanels.tsx#ReimbursementsPanel': ReimbursementsPanel,
  'features/field-portal/FinancePanels.tsx#PayIdentityPanel': PayIdentityPanel,
  'features/finance/BankImport.tsx#BankImport': BankImport,
  'features/finance/BookingInvoiceGo.tsx#BookingInvoiceGo': BookingInvoiceGo,
  'features/finance/FeedSync.tsx#FeedSync': FeedSync,
  'features/finance/QuickPayment.tsx#QuickPayment': QuickPayment,
  'features/insurance/FaxVersion.tsx#FaxVersion': FaxVersion,
  'features/insurance/InvoiceEditor.tsx#InvoiceEditor': InvoiceEditor,
  'features/insurance/NewInsuranceRental.tsx#NewInsuranceRental': NewInsuranceRental,
  'features/sourcing/SupplierQuoteForm.tsx#SupplierQuoteForm': SupplierQuoteForm,
  'features/tolls/Profiles.tsx#ProfileList': ProfileList,
  'features/tolls/TollReader.tsx#TollReader': TollReader,
  'features/tolls/TollReview.tsx#TollReview': TollReview,
  'features/tracker-customer/ReleaseButton.tsx#ReleaseButton': ReleaseButton
};
