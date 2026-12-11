import type { ClientComp } from '../types';
import { StuckHelp } from './StuckHelp';
import { BugReportButton } from './BugReport';
import { GuideMe } from './GuideMe';
import { AssistantLauncher } from './AssistantLauncher';
import { PushAlertsCard } from './PushAlertsCard';
import { LivePortal, LiveRefresh } from './Live';
import { GuideBanner } from './GuideBanner';
import { ActivityBeat } from './ActivityBeat';

// REQ-844 slice 3 (sframe): the parts of the staff and Admin portal frame: Stuck? help, Report a bug, Guide me, the
// Assistant and Phone alerts.
export const CLIENTS: Record<string, ClientComp> = {
  'features/help/StuckHelp.tsx#StuckHelp': StuckHelp as ClientComp,
  'features/bug-report/BugReport.tsx#BugReportButton': BugReportButton as ClientComp,
  'features/guide-me/GuideMe.tsx#GuideMe': GuideMe as ClientComp,
  'features/assistant/AssistantLauncher.tsx#AssistantLauncher': AssistantLauncher as ClientComp,
  'features/push/PushAlertsCard.tsx#PushAlertsCard': PushAlertsCard as ClientComp,
  'features/live/realtime/LiveRefresh.tsx#LiveRefresh': LiveRefresh as ClientComp,
  'features/live/realtime/LiveRefresh.tsx#LivePortal': LivePortal as ClientComp,
  'features/guides/GuideClient.tsx#GuideBannerClient': GuideBanner as ClientComp,
  'features/staff-clock/ActivityBeat.tsx#ActivityBeat': ActivityBeat as ClientComp
};
