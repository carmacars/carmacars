import type { ClientComp } from '../types';
import { TrackingSignal } from './ActivityBeat';
import { AddButton } from './AddButton';
import { AvailabilityGrid } from './AvailabilityGrid';
import { QueueRunner } from './camera-queue';
import { CameraTab } from './CameraTab';
import { FieldButton } from './FieldButton';
import { FieldTabs } from './FieldTabs';
import { FieldTray } from './FieldTray';
import { IdMatch } from './IdMatch';
import { JobCardSteps } from './JobCardSteps';
import { JobChecklist } from './JobChecklist';
import { LicenceReview } from './LicenceReview';
import { LocationCard } from './LocationCard';
import { PayIdentityForm } from './PayIdentityForm';
import { HelpSearch, RenterHelp } from './RenterHelp';
import { ShiftStrip } from './ShiftStrip';
import { SpendReceipt } from './SpendReceipt';
import { StartChecklist } from './StartChecklist';
import { WorkCard } from './WorkCard';

// REQ-844 slice 3 (staff roles): native counterparts of this area's website client components, by the website's id.
export const CLIENTS: Record<string, ClientComp> = {
  'features/field/FieldButton.tsx#FieldButton': FieldButton,
  'features/field/IdMatch.tsx#IdMatch': IdMatch,
  'features/field/queue.ts#QueueRunner': QueueRunner,
  'features/field/LicenceReview.tsx#LicenceReview': LicenceReview,
  'features/field/StartChecklist.tsx#StartChecklist': StartChecklist,
  'features/field/JobChecklist.tsx#JobChecklist': JobChecklist,
  'features/field-portal/AvailabilityGrid.tsx#AvailabilityGrid': AvailabilityGrid,
  'features/field-portal/CameraTab.tsx#CameraTab': CameraTab as ClientComp,
  'features/field-portal/FieldTray.tsx#FieldTray': FieldTray,
  'features/field-portal/RenterHelp.tsx#RenterHelp': RenterHelp,
  'features/field-portal/RenterHelp.tsx#HelpSearch': HelpSearch,
  'features/field-portal/JobCardSteps.tsx#JobCardSteps': JobCardSteps,
  'features/field-portal/ShiftStrip.tsx#ShiftStrip': ShiftStrip,
  'features/field-portal/WorkCard.tsx#WorkCard': WorkCard,
  'features/field-portal/AddButton.tsx#AddButton': AddButton,
  'features/field-portal/PayIdentityForm.tsx#PayIdentityForm': PayIdentityForm,
  'features/field-portal/SpendReceipt.tsx#SpendReceipt': SpendReceipt,
  'features/location/LocationCard.tsx#LocationCard': LocationCard,
  'features/staff-clock/ActivityBeat.tsx#TrackingSignal': TrackingSignal,
  'features/field-portal/FieldTabs.tsx#FieldTabs': FieldTabs as ClientComp
};
