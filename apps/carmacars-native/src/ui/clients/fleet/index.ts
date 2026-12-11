import type { ClientComp } from '../types';
import { CalendarSync } from './CalendarSync';
import { CheckinChecklist } from './Checklist';
import { PrepPanel, WorkListsPanel } from './FleetPanels';
import { OfferComposer } from './OfferComposer';
import { Bulk } from './Bulk';
import { OneBooking } from './OneBooking';
import { OnboardingPhotos } from './OnboardingPhotos';
import { VinList } from './VinList';
import { PermitBulk } from './PermitBulk';
import { TuroCarClient, TuroPanelClient } from './TuroSync';

// REQ-842 slice 5 (fleet): the native counterparts of the website's client components in this area, by the
// website's id (module#Export, the id the screen route sends).
export const CLIENTS: Record<string, ClientComp> = {
  'features/calendar/CalendarSync.tsx#CalendarSync': CalendarSync,
  'features/calendar/TuroSync.tsx#TuroPanel': TuroPanelClient,
  'features/calendar/TuroSync.tsx#TuroCar': TuroCarClient,
  'features/checkins/Checklist.tsx#CheckinChecklist': CheckinChecklist,
  'features/field-portal/FleetPanels.tsx#PrepPanel': PrepPanel,
  'features/field-portal/FleetPanels.tsx#WorkListsPanel': WorkListsPanel,
  'features/offers/OfferComposer.tsx#OfferComposer': OfferComposer,
  'features/old-photos/Bulk.tsx#Bulk': Bulk,
  'features/old-photos/OneBooking.tsx#OneBooking': OneBooking,
  'features/onboarding/OnboardingPhotos.tsx#OnboardingPhotos': OnboardingPhotos,
  'features/onboarding/VinList.tsx#VinList': VinList,
  'features/vehicles/PermitBulk.tsx#PermitBulk': PermitBulk
};
