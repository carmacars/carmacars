import type { ClientComp } from '../types';
import { ReleaseButton } from './ReleaseButton';
import { GeminiRedoCar, ListingCapture, ListingReview, ListingSteps, NeedCell, PhotoStandard, ProgressCell, ShowroomAll } from './listing';
import { StudioSet } from './StudioSet';
import { ListingCover } from './Cover';
import { ExtraOrder } from './ExtraOrder';
import { PhotoViews } from './PhotoViews';
import { DriveImport } from './drive-import';
import { CarCopyPanel, DeleteCar, DeleteSampleCars, HashTab, MakeAgain, OwnerHandoffForm, RecordService, Registration, RepairCostForm } from './vehicle';
import { BulkRates, CarLeadTime, PriceLimitsForm, PriceLimitsView, RateCardForm } from './rates';
import { CarTermsTable } from './terms';
import { AddCarForm, SampleCarsToggle } from './supply';
import { FindPins, FleetTracking, IngestKey } from './tracking';

// REQ-842 slice 2: the native counterparts of the website's client components in this area, by the website's id
// (module#Export, the id the screen route sends).
export const CLIENTS: Record<string, ClientComp> = {
  'features/tracker-customer/ReleaseButton.tsx#ReleaseButton': ReleaseButton,
  'features/listing/ListingProgress.tsx#ProgressCell': ProgressCell,
  'features/listing/ListingProgress.tsx#ListingSteps': ListingSteps,
  'features/listing/PhotosNeeded.tsx#NeedCell': NeedCell,
  'features/listing/Showroom.tsx#ShowroomAll': ShowroomAll,
  'features/listing/Showroom.tsx#GeminiRedoCar': GeminiRedoCar,
  'features/listing/PhotoStandard.tsx#PhotoStandard': PhotoStandard,
  'features/listing/StudioSet.tsx#StudioSet': StudioSet,
  'features/listing/Cover.tsx#ListingCover': ListingCover,
  'features/listing/ExtraOrder.tsx#ExtraOrder': ExtraOrder,
  'features/listing/PhotoViews.tsx#PhotoViews': PhotoViews,
  'features/admin/ListingReview.tsx#ListingReview': ListingReview,
  'features/listing/ListingCapture.tsx#ListingCapture': ListingCapture,
  'features/drive-import/DriveImport.tsx#DriveImport': DriveImport,
  'features/seo/CarCopyPanel.tsx#CarCopyPanel': CarCopyPanel,
  'features/vehicles/Registration.tsx#Registration': Registration,
  'features/supply/DeleteCar.tsx#DeleteCar': DeleteCar,
  'features/supply/DeleteCar.tsx#DeleteSampleCars': DeleteSampleCars,
  'features/rates/RateCardForm.tsx#RateCardForm': RateCardForm,
  'features/rates/LeadTimeEditor.tsx#CarLeadTime': CarLeadTime,
  'features/rates/PriceLimits.tsx#PriceLimitsForm': PriceLimitsForm,
  'features/rates/PriceLimits.tsx#PriceLimitsView': PriceLimitsView,
  'features/owner-billing/CarTerms.tsx#CarTermsTable': CarTermsTable,
  'features/vehicle-page/HashTab.tsx#HashTab': HashTab,
  'features/onboarding/MakeAgain.tsx#MakeAgain': MakeAgain,
  'features/profit-extras/RepairCostForm.tsx#RepairCostForm': RepairCostForm,
  'features/handover/OwnerHandoffForm.tsx#OwnerHandoffForm': OwnerHandoffForm,
  'features/maintenance/RecordService.tsx#RecordService': RecordService,
  'features/admin/BulkRates.tsx#BulkRates': BulkRates,
  'features/supply/AddCarForm.tsx#AddCarForm': AddCarForm,
  'features/supply/SampleCarsToggle.tsx#SampleCarsToggle': SampleCarsToggle,
  'features/tracking/FleetTracking.tsx#FleetTracking': FleetTracking,
  'features/tracking/IngestKey.tsx#IngestKey': IngestKey,
  'features/tracking/FindPins.tsx#FindPins': FindPins
};
