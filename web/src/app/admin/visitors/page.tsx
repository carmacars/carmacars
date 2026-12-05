import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { liveMap } from '@/server/admin/live-map';
import type { Inbox, LiveData } from '@/features/live/staff';
import { liveWithoutContact } from '@/features/live/contact';
import { historyParams, type HistoryData } from '@/features/visitors/history';
import type { FunnelData } from '@/features/visitors/funnel';
import type { PhoneInboxData } from '@/features/phone/client';
import { VisitorsPage } from '@/features/visitors/VisitorsPage';
import { viewOf } from '@/features/visitors/tabs';
import type { ActiveUsers } from '@/features/visitors/ActiveUsersStrip';
import { caught } from '@/server/caught';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Visitors', path: '/admin/visitors', noindex: true, description: 'Who is on the site now, the chats and texts with them, and who came before.' });

const ID = /^[0-9a-f-]{36}$/;
// Today > Visitors (Release 26; r27 consolidation: Live chat is its Chat tab): Live now, Chat and History on one page
// (features/visitors/VisitorsPage.tsx). The old addresses (/admin/live, /admin/live/history, /admin/live-map without
// ?tv=1, /admin/chat) send here with their query kept. Admins only, as before; the map and Live now are drawn without
// any phone or email ("Show contact" asks for them).
export default async function Visitors({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ user, read }, sp] = await Promise.all([page('/admin/visitors'), searchParams]);
  const view = viewOf(sp.view);
  const id = typeof sp.id === 'string' && ID.test(sp.id) ? sp.id : undefined;
  // r47: every read has a fallback (the page says which part did not load), as r46 did for Game leads: one busy read
  // failed the whole page (React #441)
  const [map, live, hist, chat, phone, counts, funnel, active] = await Promise.all([
    view === 'chat' || view === 'funnel' ? Promise.resolve(null) : liveMap(user.id, false).catch(() => null),
    view === 'live' ? read<LiveData>('live_visitors').then(liveWithoutContact).catch(caught('/admin/visitors', 'live_visitors', null)) : Promise.resolve(null),
    view === 'history' ? read<HistoryData>('visitor_history', historyParams(sp)).catch(caught('/admin/visitors', 'visitor_history', null)) : Promise.resolve(null),
    view === 'chat' && sp.inbox !== 'phone' ? read<Inbox>('chat_inbox').catch(caught('/admin/visitors', 'chat_inbox', null)) : Promise.resolve(null),
    view === 'chat' ? read<PhoneInboxData>('phone_inbox').catch(caught('/admin/visitors', 'phone_inbox', null)) : Promise.resolve(null),
    read<{ waiting: number; hot?: number }>('chat_counts').catch(() => ({ waiting: 0, hot: 0 })),
    view === 'funnel' ? read<FunnelData>('funnel_weekly', { weeks: 12 }).catch(caught('/admin/visitors', 'funnel_weekly', null)) : Promise.resolve(null),
    read<ActiveUsers>('visitor_active_users').catch(caught('/admin/visitors', 'visitor_active_users', null))
  ]);
  return <VisitorsPage portal="admin" view={view} sp={sp} kicker="Today" openId={id}
    d={{ map, live, hist, chat, phone, funnel, active, hot: Number(counts.hot) || 0, waiting: Number(counts.waiting) || 0 }} />;
}
