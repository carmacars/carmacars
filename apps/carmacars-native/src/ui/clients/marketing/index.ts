import type { ClientComp } from '../types';
import { AdminAccessForm, SampleRowActions, SampleThumb, SampleUpload } from './SamplePhotosClient';
import { CopyText } from './CopyText';
import { ChannelPartners } from './ChannelPartners';
import { CopyFeed } from './CopyFeed';
import { DeckFrame } from './DeckFrame';
import { AssumptionsForm } from './AssumptionsForm';
import { GeminiStudio } from './GeminiStudio';
import { MarketingPhotos, SceneReferences } from './Marketing';
import { MissingAngles } from './MissingAngle';
import { ShowroomPlates } from './ShowroomPlates';
import { CopyValue } from './CopyValue';
import { ConnectForm, CopyField, RunButtons } from './PartnerCrmClient';
import { OutsideReviewForm } from './OutsideReviewForm';
import { AvailabilityForm } from './AvailabilityForm';
import { Regenerate, WriteMonth } from './CalendarButtons';
import { ShortVideo } from './ShortVideo';
import { SocialPictures } from './SocialPictures';
import { SocialQueue } from './SocialQueue';
import { ChannelChart } from './ChannelChart';

// REQ-842 slice 5 (Admin rest): the native counterparts of the website's client components in this area, by the
// website's id (module#Export, the id the screen route sends).
export const CLIENTS: Record<string, ClientComp> = {
  'features/admin/SamplePhotosClient.tsx#AdminAccessForm': AdminAccessForm,
  'features/admin/SamplePhotosClient.tsx#SampleRowActions': SampleRowActions,
  'features/admin/SamplePhotosClient.tsx#SampleThumb': SampleThumb,
  'features/admin/SamplePhotosClient.tsx#SampleUpload': SampleUpload,
  'features/ads/ChannelChart.tsx#ChannelChart': ChannelChart,
  'features/ads/CopyText.tsx#CopyText': CopyText,
  'features/channel/ChannelPartners.tsx#ChannelPartners': ChannelPartners,
  'features/channels/CopyFeed.tsx#CopyFeed': CopyFeed,
  'features/deck/DeckFrame.tsx#DeckFrame': DeckFrame,
  'features/finance-model/AssumptionsForm.tsx#AssumptionsForm': AssumptionsForm,
  'features/gemini-studio/GeminiStudio.tsx#GeminiStudio': GeminiStudio,
  'features/listing/Marketing.tsx#MarketingPhotos': MarketingPhotos,
  'features/listing/Marketing.tsx#SceneReferences': SceneReferences,
  'features/listing/MissingAngle.tsx#MissingAngles': MissingAngles,
  'features/listing/ShowroomPlates.tsx#ShowroomPlates': ShowroomPlates,
  'features/marketplace/CopyValue.tsx#CopyValue': CopyValue,
  'features/partner-crm/PartnerCrmClient.tsx#ConnectForm': ConnectForm,
  'features/partner-crm/PartnerCrmClient.tsx#CopyField': CopyField,
  'features/partner-crm/PartnerCrmClient.tsx#RunButtons': RunButtons,
  'features/reviews/OutsideReviewForm.tsx#OutsideReviewForm': OutsideReviewForm,
  'features/sales/AvailabilityForm.tsx#AvailabilityForm': AvailabilityForm,
  'features/social/CalendarButtons.tsx#Regenerate': Regenerate,
  'features/social/CalendarButtons.tsx#WriteMonth': WriteMonth,
  'features/social/ShortVideo.tsx#ShortVideo': ShortVideo,
  'features/social/SocialPictures.tsx#SocialPictures': SocialPictures,
  'features/social/SocialQueue.tsx#SocialQueue': SocialQueue
};
