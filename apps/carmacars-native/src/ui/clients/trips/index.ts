import type { ClientComp } from '../types';
import { AvailabilityView } from './AvailabilityView';
import { BookingsNow } from './BookingsNow';
import { DraftGone } from './DraftGone';
import { EndedTrips } from './EndedTrips';
import { ManualRentalForm } from './ManualRentalForm';
import { MasterCalendar } from './MasterCalendar';
import { OutToday } from './OutToday';

// REQ-842 slice 2: the native counterparts of the website's client components in this area, by the website's id
// (module#Export, the id the screen route sends). Filled by the area's builder.
export const CLIENTS: Record<string, ClientComp> = {
  'features/bookings-now/BookingsNow.tsx#BookingsNow': BookingsNow,
  'features/bookings-now/OutToday.tsx#OutToday': OutToday,
  'features/supply/ManualRentalForm.tsx#ManualRentalForm': ManualRentalForm,
  'features/insurance/DraftGone.tsx#DraftGone': DraftGone,
  'features/past-trips/EndedTrips.tsx#EndedTrips': EndedTrips,
  'features/admin/AvailabilityView.tsx#AvailabilityView': AvailabilityView,
  'features/admin/MasterCalendar.tsx#MasterCalendar': MasterCalendar
};
