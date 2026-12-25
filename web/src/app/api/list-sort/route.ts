import { foreignOrigin } from '@/lib/security/same-origin';
import { saveListSort } from '@/server/list-sorts';

// REQ-1336: POST {list, sort} from the shared Sort control (features/admin/SortTable.tsx): the person's choice for a list.
// Same origin, small, only known lists and sorts; the page has already changed its order, so a refusal is silent there.
export const dynamic = 'force-dynamic';
const answer = (status: number) => new Response(null, { status, headers: { 'cache-control': 'no-store' } });

export async function POST(req: Request) {
  if (foreignOrigin(req.headers.get('origin'), req.headers.get('host'), req.headers.get('sec-fetch-site'))) return answer(403);
  const text = await req.text().catch(() => '');
  if (!text || text.length > 500) return answer(400);
  let b: unknown;
  try { b = JSON.parse(text); } catch { return answer(400); }
  if (!b || typeof b !== 'object') return answer(400);
  return answer(await saveListSort(b).then((ok) => (ok ? 204 : 400), () => 400));
}
