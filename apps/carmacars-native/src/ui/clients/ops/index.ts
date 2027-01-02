import type { ClientComp } from '../types';
import { AgentsPanel } from './AgentsPanel';
import { KnowledgeAdd, KnowledgeChange } from './KnowledgeChange';
import { LookAgain } from '../common/LookAgain';
import { NotWrong } from './NotWrong';
import { UndoAction } from './UndoAction';
import { DemoOwner, DemoRenter } from './DemoPortals';
import { LiveMap } from './LiveMap';
import { ChatInbox } from './ChatInbox';
import { LiveVisitors } from './LiveVisitors';
import { LensPanel } from './Lens';
import { PhoneInbox } from './PhoneInbox';
import { PhoneTimeline } from './PhoneTimeline';
import { CallBody } from './CallBody';
import { HistoryRows } from './HistoryRows';
import { RenterNotesLoader } from './RenterNotes';
import { ReplyChannels } from './ReplyChannels';

// REQ-842 slice 5 (Admin rest): the native counterparts of the website's client components in this area, by the
// website's id (module#Export, the id the screen route sends).
export const CLIENTS: Record<string, ClientComp> = {
  'components/LookAgain.tsx#LookAgain': LookAgain,
  'features/agents/NotWrong.tsx#NotWrong': NotWrong,
  'features/agents/AgentsPanel.tsx#AgentsPanel': AgentsPanel,
  'features/agents/KnowledgeChange.tsx#KnowledgeAdd': KnowledgeAdd,
  'features/agents/KnowledgeChange.tsx#KnowledgeChange': KnowledgeChange,
  'features/agents/UndoAction.tsx#UndoAction': UndoAction,
  'features/demo/DemoPortals.tsx#DemoOwner': DemoOwner,
  'features/demo/DemoPortals.tsx#DemoRenter': DemoRenter,
  'features/live-map/LiveMap.tsx#LiveMap': LiveMap,
  'features/live/ChatInbox.tsx#ChatInbox': ChatInbox,
  'features/live/LiveVisitors.tsx#LiveVisitors': LiveVisitors,
  'features/lens/LensPanel.tsx#LensPanel': LensPanel,
  'features/phone/PhoneInbox.tsx#PhoneInbox': PhoneInbox,
  'features/phone/PhoneTimeline.tsx#PhoneTimeline': PhoneTimeline,
  'features/phone/client.tsx#CallBody': CallBody,
  'features/caller/RenterNotes.tsx#RenterNotesLoader': RenterNotesLoader,
  'features/reply-channels/ReplyChannels.tsx#ReplyChannels': ReplyChannels,
  'features/visitors/HistoryRows.tsx#HistoryRows': HistoryRows
};
