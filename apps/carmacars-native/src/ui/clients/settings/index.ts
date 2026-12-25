import type { ClientComp } from '../types';
import { AddonsAdmin } from './AddonsAdmin';
import { IssueInvoices, PendingTerms, SendLinkForm, TermsForm, TrackerActions } from './AdminForms';
import { LogoUpload } from './SettingsClient';
import { StaffDefaults } from './StaffDefaults';
import { SettingsIndex } from './SettingsIndex';
import { AlertRules } from './AlertRules';
import { AlertSettings } from './AlertSettings';
import { AlertsFeed } from './AlertsFeed';
import { KeyPayouts, NewKey, RevokeKey } from './ApiAccessAdmin';
import { AppUnlockCard } from './AppUnlockCard';
import { DeleteAccountCard } from './DeleteAccountCard';
import { AutoReplies } from './AutoReplies';
import { GuidedStepsEditor } from './GuidedStepsEditor';
import { GameSettings } from './GameSettings';
import { SignalSettings } from './SignalSettings';
import { NotificationPrefs } from './NotificationPrefs';
import { StaffLine } from './StaffLine';
import { VoiceSelfCheck } from './VoiceSelfCheck';
import { PlaceRegions, PlaceSettings, PlaceTerms } from './PlacesAdmin';
import { SelfProfile } from './SelfProfile';
import { SignInSettings } from './SignInSettings';
import { ChangeEmail } from './ChangeEmail';
import { PushPrompt } from './PushPrompt';
import { CarLeadTime, LeadTimeSettings } from './LeadTimeEditor';
import { SalesSettings } from './SalesSettings';
import { ArticleEditor, PageEditor } from './SeoAdmin';
import { ShiftFeedControls } from './ShiftFeedControls';
import { SoundSettings } from './SoundSettings';
import { StaffFunctions } from './StaffFunctions';
import { ClassRules } from './ClassRules';
import { AiAnswerCheck } from './AiAnswerCheck';

// REQ-842 slice 5 (Admin rest): the native counterparts of the website's client components in this area, by the
// website's id (module#Export, the id the screen route sends).
export const CLIENTS: Record<string, ClientComp> = {
  'features/addons/AddonsAdmin.tsx#AddonsAdmin': AddonsAdmin,
  'features/admin/AiAnswerCheck.tsx#AiAnswerCheck': AiAnswerCheck,
  'features/admin/AdminForms.tsx#IssueInvoices': IssueInvoices,
  'features/admin/AdminForms.tsx#PendingTerms': PendingTerms,
  'features/admin/AdminForms.tsx#SendLinkForm': SendLinkForm,
  'features/admin/AdminForms.tsx#TermsForm': TermsForm,
  'features/admin/AdminForms.tsx#TrackerActions': TrackerActions,
  'features/admin/SettingsClient.tsx#LogoUpload': LogoUpload,
  'features/admin/StaffDefaults.tsx#StaffDefaults': StaffDefaults,
  'features/handover/GuidedStepsEditor.tsx#GuidedStepsEditor': GuidedStepsEditor,
  'features/admin/settings-index/SettingsIndex.tsx#SettingsIndex': SettingsIndex,
  'features/alerts/AlertRules.tsx#AlertRules': AlertRules,
  'features/alerts/AlertSettings.tsx#AlertSettings': AlertSettings,
  'features/alerts/AlertsFeed.tsx#AlertsFeed': AlertsFeed,
  'features/api-access/ApiAccessAdmin.tsx#KeyPayouts': KeyPayouts,
  'features/api-access/ApiAccessAdmin.tsx#NewKey': NewKey,
  'features/api-access/ApiAccessAdmin.tsx#RevokeKey': RevokeKey,
  'features/app-shell/AppUnlockCard.tsx#AppUnlockCard': AppUnlockCard,
  'features/app-shell/DeleteAccountCard.tsx#DeleteAccountCard': DeleteAccountCard,
  'features/auto-reply/AutoReplies.tsx#AutoReplies': AutoReplies,
  'features/games/GameSettings.tsx#GameSettings': GameSettings,
  'features/live/SignalSettings.tsx#SignalSettings': SignalSettings,
  'features/notifications/NotificationPrefs.tsx#NotificationPrefs': NotificationPrefs,
  'features/phone/StaffLine.tsx#StaffLine': StaffLine,
  'features/phone/VoiceSelfCheck.tsx#VoiceSelfCheck': VoiceSelfCheck,
  'features/places/PlacesAdmin.tsx#PlaceRegions': PlaceRegions,
  'features/places/PlacesAdmin.tsx#PlaceSettings': PlaceSettings,
  'features/places/PlacesAdmin.tsx#PlaceTerms': PlaceTerms,
  'features/portal/SelfProfile.tsx#SelfProfile': SelfProfile,
  'features/portal/SignInSettings.tsx#SignInSettings': SignInSettings,
  'features/portal/ChangeEmail.tsx#ChangeEmail': ChangeEmail,
  'features/push/PushPrompt.tsx#PushPrompt': PushPrompt,
  'features/rates/LeadTimeEditor.tsx#LeadTimeSettings': LeadTimeSettings,
  'features/rates/LeadTimeEditor.tsx#CarLeadTime': CarLeadTime,
  'features/sales-leads/SalesSettings.tsx#SalesSettings': SalesSettings,
  'features/seo/SeoAdmin.tsx#ArticleEditor': ArticleEditor,
  'features/seo/SeoAdmin.tsx#PageEditor': PageEditor,
  'features/shift-feed/ShiftFeedControls.tsx#ShiftFeedControls': ShiftFeedControls,
  'features/sounds/SoundSettings.tsx#SoundSettings': SoundSettings,
  'features/staff/StaffFunctions.tsx#StaffFunctions': StaffFunctions,
  'features/vehicles/ClassRules.tsx#ClassRules': ClassRules
};
