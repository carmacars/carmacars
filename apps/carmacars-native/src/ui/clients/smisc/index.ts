import type { ClientComp } from '../types';
import { AcceptCard } from './AcceptCard';
import { AnimatedNumber } from './AnimatedNumber';
import { CardTable } from './CardTable';
import { CopyLink } from './CopyLink';
import { NotifyChannelCard } from './NotifyChannel';
import { RewardsGameClient } from './RewardsGameClient';
import { TermsAccept } from './TermsAccept';
import { VisitorPulse } from './VisitorPulse';
import { WaitTimer } from './WaitTimer';

// REQ-844 slice 3 (staff roles): native counterparts of this area's website client components, by the website's id.
export const CLIENTS: Record<string, ClientComp> = {
  'features/terms/TermsAccept.tsx#TermsAccept': TermsAccept as ClientComp,
  'components/portal-ui/AnimatedNumber.tsx#AnimatedNumber': AnimatedNumber,
  'components/portal-ui/WaitTimer.tsx#WaitTimer': WaitTimer,
  'features/card/AcceptCard.tsx#AcceptCard': AcceptCard,
  'features/coverage/CardTable.tsx#CardTable': CardTable,
  'features/portal/CopyLink.tsx#CopyLink': CopyLink,
  'features/portal/NotifyChannel.tsx#NotifyChannelCard': NotifyChannelCard,
  'features/pulse/VisitorPulse.tsx#VisitorPulse': VisitorPulse,
  'features/rewards/RewardsGameClient.tsx#RewardsGameClient': RewardsGameClient
};
