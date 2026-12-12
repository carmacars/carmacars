import 'server-only';
import type { Inbox, LiveData } from '@/features/live/staff';
import { liveWithoutContact } from '@/features/live/contact';
import { historyParams, type HistoryData } from '@/features/visitors/history';
import type { FunnelData } from '@/features/visitors/funnel';
import type { PhoneInboxData } from '@/features/phone/client';
import { viewOf } from '@/features/visitors/tabs';
import type { ActiveUsers } from '@/features/visitors/ActiveUsersStrip';
import type { MapView } from '@/features/live-map/model';
import { caught } from '@/server/caught';

type Read = <T>(what: string, p?: Record<string, unknown>) => Promise<T>;
const ID = /^[0-9a-f-]{36}$/;

/** REQ-791: the reads of Visitors (Live now, Chat with Texts and calls, History, Funnel), the same for Admin and staff; the
 *  map comes from each portal's own read. r47: every read has a fallback (the page says which part did not load): one busy
 *  read failed the whole page (React #441). */
export async function visitorsData(path: string, read: Read, sp: Record<string, string | string[] | undefined>, map: () => Promise<MapView | null>) {
  const view = viewOf(sp.view);
  const id = typeof sp.id === 'string' && ID.test(sp.id) ? sp.id : undefined;
  const [m, live, hist, chat, phone, counts, funnel, active] = await Promise.all([
    view === 'chat' || view === 'funnel' || view === 'lens' ? Promise.resolve(null) : map(),
    view === 'live' ? read<LiveData>('live_visitors').then(liveWithoutContact).catch(caught(path, 'live_visitors', null)) : Promise.resolve(null),
    view === 'history' ? read<HistoryData>('visitor_history', historyParams(sp)).catch(caught(path, 'visitor_history', null)) : Promise.resolve(null),
    view === 'chat' && sp.inbox !== 'phone' ? read<Inbox>('chat_inbox').catch(caught(path, 'chat_inbox', null)) : Promise.resolve(null),
    view === 'chat' ? read<PhoneInboxData>('phone_inbox').catch(caught(path, 'phone_inbox', null)) : Promise.resolve(null),
    read<{ waiting: number; hot?: number }>('chat_counts').catch(() => ({ waiting: 0, hot: 0 })),
    view === 'funnel' ? read<FunnelData>('funnel_weekly', { weeks: 12 }).catch(caught(path, 'funnel_weekly', null)) : Promise.resolve(null),
    read<ActiveUsers>('visitor_active_users').catch(caught(path, 'visitor_active_users', null))
  ]);
  return { view, id, d: { map: m, live, hist, chat, phone, funnel, active, hot: Number(counts.hot) || 0, waiting: Number(counts.waiting) || 0 } };
}
