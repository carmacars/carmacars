import type { ClientComp } from '../types';
import { BookingMoney } from './BookingMoney';
import { BookingFees } from './BookingFees';
import { BookingEdit } from './BookingEdit';
import { BookingPeriods } from './BookingPeriods';
import { ExtensionMoney } from './ExtensionMoney';
import { EtransferReports } from './EtransferReports';
import { DepositSettle } from './DepositSettle';
import { BillingChange } from './BillingChange';
import { ProtectionChange } from './ProtectionChange';
import { BookingAddons, WinterTireCard } from './BookingAddons';
import { InsurerClaimEdit, InsurerFeesCard } from './Insurers';
import { CarChange } from './CarChange';
import { CoverAutobuyForm, CoverPolicyForm } from './CoverPolicy';
import { BillPay, CityPay, MoneyAuto } from './MoneyAuto';
import { MoneySync, Unmatched } from './Unmatched';
import { ClaimForm, ClaimItemForm, DepositChange, InvoiceBuilder, TiresForm } from './forms-1131';

// REQ-842 slice 2: the native counterparts of the website's client components in this area, by the website's id
// (module#Export, the id the screen route sends).
export const CLIENTS: Record<string, ClientComp> = {
  'features/money-auto/MoneyAuto.tsx#MoneyAuto': MoneyAuto,
  'features/money-auto/BillPay.tsx#BillPay': BillPay,
  'features/money-auto/CityPay.tsx#CityPay': CityPay,
  'features/cover-policy/CoverPolicyForm.tsx#CoverPolicyForm': CoverPolicyForm,
  'features/cover-policy/CoverAutobuyForm.tsx#CoverAutobuyForm': CoverAutobuyForm,
  'features/finance/MoneySync.tsx#MoneySync': MoneySync as ClientComp,
  'features/finance/InvoiceBuilder.tsx#InvoiceBuilder': InvoiceBuilder as ClientComp,
  'features/company-claims/ClaimForms.tsx#ClaimForm': ClaimForm as ClientComp,
  'features/company-claims/ClaimForms.tsx#ClaimItemForm': ClaimItemForm as ClientComp,
  'features/money/DepositChange.tsx#DepositChange': DepositChange as ClientComp,
  'features/vehicles/TiresForm.tsx#TiresForm': TiresForm as ClientComp,
  'features/finance/Unmatched.tsx#Unmatched': Unmatched as ClientComp,
  'features/money/BookingMoney.tsx#BookingMoney': BookingMoney,
  'features/money/BookingFees.tsx#BookingFees': BookingFees,
  'features/money/BookingEdit.tsx#BookingEdit': BookingEdit,
  'features/money/BookingPeriods.tsx#BookingPeriods': BookingPeriods,
  'features/money/ExtensionMoney.tsx#ExtensionMoney': ExtensionMoney,
  'features/money/EtransferReports.tsx#EtransferReports': EtransferReports,
  'features/admin/DepositSettle.tsx#DepositSettle': DepositSettle,
  'features/bookings-now/BillingChange.tsx#BillingChange': BillingChange,
  'features/protection/ProtectionChange.tsx#ProtectionChange': ProtectionChange,
  'features/addons/BookingAddons.tsx#BookingAddons': BookingAddons,
  'features/addons/WinterTireCard.tsx#WinterTireCard': WinterTireCard,
  'features/insurers/InsurerFeesCard.tsx#InsurerFeesCard': InsurerFeesCard,
  'features/insurers/InsurerClaimEdit.tsx#InsurerClaimEdit': InsurerClaimEdit,
  'features/booking-page/CarChange.tsx#CarChange': CarChange
};
