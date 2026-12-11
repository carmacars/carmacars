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

// REQ-842 slice 2: the native counterparts of the website's client components in this area, by the website's id
// (module#Export, the id the screen route sends).
export const CLIENTS: Record<string, ClientComp> = {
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
