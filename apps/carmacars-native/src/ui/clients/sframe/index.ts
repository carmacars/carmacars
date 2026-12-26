import type { ClientComp } from '../types';
import { StuckHelp } from './StuckHelp';
import { BugReportButton } from './BugReport';
import { GuideMe } from './GuideMe';
import { AssistantLauncher } from './AssistantLauncher';
import { PushAlertsCard } from './PushAlertsCard';
import { LivePortal, LiveRefresh } from './Live';
import { ActivityBeat } from './ActivityBeat';
import { WhatsNew } from './WhatsNew';

// REQ-844 slice 3 (sframe): the parts of the staff and Admin portal frame: Stuck? help, Report a bug, Guide me, the
// Assistant and Phone alerts.
export const CLIENTS: Record<string, ClientComp> = {
  // a notice of the staff portal's first page does not repeat on every page (the home address stood on all of them, Dec 25)
  'features/staff/OnToday.tsx#OnToday': (({ kids, ctx }) => (['/staff', '/staff/field'].includes(ctx.path.split('?')[0]!) ? kids : null)) as ClientComp,
  'features/help/StuckHelp.tsx#HelpStuckHelp': StuckHelp as ClientComp,
  'features/bug-report/BugReport.tsx#BugReportButton': BugReportButton as ClientComp,
  'features/guide-me/GuideMe.tsx#GuideMe': GuideMe as ClientComp,
  'features/assistant/AssistantLauncher.tsx#AssistantLauncher': AssistantLauncher as ClientComp,
  'features/push/PushAlertsCard.tsx#PushAlertsCard': PushAlertsCard as ClientComp,
  'features/live/realtime/LiveRefresh.tsx#LiveRefresh': LiveRefresh as ClientComp,
  'features/live/realtime/LiveRefresh.tsx#LivePortal': LivePortal as ClientComp,
  // the "New here? Read the guide" banner sat on top of every tab; in the app the guide is Guide me in More (Dec 12)
  'features/guides/GuideClient.tsx#GuideBannerClient': (() => null) as ClientComp,
  'features/staff-clock/ActivityBeat.tsx#ActivityBeat': ActivityBeat as ClientComp,
  'features/whats-new/WhatsNewStaff.tsx#WhatsNewStaff': WhatsNew as ClientComp
};
