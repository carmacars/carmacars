import type { ClientComp } from '../types';
import { Act, SaveForm } from './act';
import { SortedBody, SortSelect, FocusRow, QuickRange, GetForm, RememberFilters, LiveWait, Countdown, GuideMeLink, PrintButton } from './misc';
import { DateInput } from './date-input';
import { InfoTip } from './info-tip';
import { RefreshIn, ViewAsButton, ViewAsPicker } from './view-as';
import { ContactButtons } from './contact';
import { CarFilterBar } from './car-filter';
export { CarPick } from './car-pick';
export { CarList, useCarList } from './car-filter';

// REQ-842 slice 2: the native counterparts of the website's client components in this area, by the website's id
// (module#Export, the id the screen route sends). Filled by the area's builder.
export const CLIENTS: Record<string, ClientComp> = {
  'features/admin/Act.tsx#Act': Act as ClientComp,
  'features/admin/Act.tsx#SaveForm': SaveForm as ClientComp,
  'features/admin/SortTable.tsx#SortedBody': SortedBody,
  'features/admin/SortTable.tsx#SortSelect': SortSelect,
  'features/car-picker/CarFilter.tsx#CarFilterBar': CarFilterBar as ClientComp,
  'features/admin/FocusRow.tsx#FocusRow': FocusRow,
  'components/DateInput.tsx#DateInput': DateInput,
  'components/QuickRange.tsx#QuickRange': QuickRange,
  'components/InfoTip.tsx#InfoTip': InfoTip,
  'components/GetForm.tsx#GetForm': GetForm,
  'features/list-filters/RememberFilters.tsx#RememberFilters': RememberFilters,
  'features/phone/QuoButtons.tsx#ContactButtons': ContactButtons,
  'features/admin/shell/LiveWait.tsx#LiveWait': LiveWait,
  'features/bookings-now/DueCountdown.tsx#DueCountdown': Countdown,
  'features/guide-me/GuideMeLink.tsx#GuideMeLink': GuideMeLink,
  'components/PrintButton.tsx#PrintButton': PrintButton,
  'features/live/realtime/LiveRefresh.tsx#RefreshIn': RefreshIn,
  'features/admin/ViewAs.tsx#ViewAsButton': ViewAsButton,
  'features/admin/ViewAs.tsx#ViewAsPicker': ViewAsPicker
};
