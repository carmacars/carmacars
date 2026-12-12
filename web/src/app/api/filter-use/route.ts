import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { currentUser } from '@/server/portal/data';
import { foreignOrigin } from '@/lib/security/same-origin';

// REQ-453: a list's filters were applied (names only, never values). One count per list, filter and day in filter_use_counts,
// so a filter nobody uses can be cut. Signed-in, same-origin, small; a failure is silent (a count never blocks a click).
export const dynamic = 'force-dynamic';
const none = () => new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });

export async function POST(req: Request) {
  if (foreignOrigin(req.headers.get('origin'), req.headers.get('host'), req.headers.get('sec-fetch-site'))) return new Response(null, { status: 403 });
  const text = await req.text().catch(() => '');
  if (!text || text.length > 2000) return none();
  let b: { list?: unknown; filters?: unknown };
  try { b = JSON.parse(text) as typeof b; } catch { return none(); }
  const user = await currentUser().catch(() => null);
  if (!user || typeof b.list !== 'string' || !Array.isArray(b.filters)) return none();
  await rpc('filter_use_record', { p_user: user.id, p: { list: b.list, filters: b.filters.filter((x) => typeof x === 'string').slice(0, 8) } as unknown as Json }, { role: 'service_role' }).catch(() => undefined);
  return none();
}
