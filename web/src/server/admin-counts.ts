import 'server-only';
import { cache } from 'react';
import { door } from '@/server/door';
import { rpc } from '@/lib/db/repo';

/** The Admin frame's counts: the rail's five numbers and the chats waiting with the hot visitors, read together. One read a
 *  request however many parts ask (React cache). The To do page waits for it before its heavy reads start (Dec 5: the frame's
 *  first byte was 450 ms because these two small reads queued behind the page's, 90 ms when they went first). */
export const adminCounts = cache(async (userId: string): Promise<Record<string, number>> => {
  const counts: Record<string, number> = {};
  const [rail, chat] = await Promise.all([
    // five numbers for the rail (public.admin_rail_counts, 0036), not the whole dashboard on every admin page
    rpc('admin_rail_counts', { p_admin: userId }, { role: 'service_role' }).then((c) => c as unknown as Record<'requests' | 'listings' | 'statements' | 'tolls' | 'refunds' | 'applications', number>, () => null),
    // chats waiting for a person (0060) and hot visitors on the site now (0086), from the same read: one badge on Visitors
    // (r27 consolidation: Live chat is its Chat tab), each tab shows its own
    door<{ waiting: number; hot?: number }>(userId, 'admin_read', 'chat_counts').catch(() => null)]);
  if (rail) {
    const c = rail;
    // r27: a section's link carries its pages' counts (Cars: listings; People: applications; Money: refunds, statements, tolls);
    // the rows on top of the pages carry each page's own
    Object.assign(counts, { '/admin/requests': c.requests, '/admin/vehicles': c.listings, '/admin/applications': c.applications ?? 0, '/admin/money?tab=day': (c.refunds ?? 0) + (c.statements ?? 0) + (c.tolls ?? 0),
      rowListings: c.listings, rowStatements: c.statements, rowTolls: c.tolls, rowRefunds: c.refunds, rowApplications: c.applications ?? 0 });
  }
  if (chat) counts['/admin/visitors'] = (Number(chat.waiting) || 0) + (Number(chat.hot) || 0);
  return counts;
});
