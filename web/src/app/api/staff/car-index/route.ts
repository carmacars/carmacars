import { realUser } from '@/server/portal/data';
import { door } from '@/server/door';
import { rpc } from '@/lib/db/repo';
import { foreignOrigin } from '@/lib/security/same-origin';

// REQ-1078: every real car with its make, model, year, plate, car code, fleet number and who owns it, for the staff car
// pickers (the database allows Admin, assistants and field staff only). Read only.
export const dynamic = 'force-dynamic';
export async function GET() {
  const user = await realUser();
  if (!user) return new Response('Not found', { status: 404 });
  try {
    const cars = await door<unknown[]>(user.id, 'ops_read', 'car_index', {});
    return Response.json({ ok: true, cars }, { headers: { 'cache-control': 'private, max-age=60' } });
  } catch { return new Response('Not found', { status: 404 }); }
}

/** REQ-1356: the car of each row of a staff list: {refs: booking numbers or record ids} gives {ref: car id} (public.car_refs, staff only). */
export async function POST(req: Request) {
  const none = () => new Response('Not found', { status: 404 });
  if (foreignOrigin(req.headers.get('origin'), req.headers.get('host'), req.headers.get('sec-fetch-site'))) return none();
  const user = await realUser();
  if (!user) return none();
  const refs = ((await req.json().catch(() => null)) as { refs?: unknown } | null)?.refs;
  if (!Array.isArray(refs) || refs.length > 1000 || !refs.every((r) => typeof r === 'string' && r.length <= 40)) return new Response('Bad request', { status: 400 });
  try {
    const cars = await rpc('car_refs', { p_user: user.id, p_refs: refs as string[] }, { role: 'service_role', skipViewAs: true });
    return Response.json({ ok: true, cars }, { headers: { 'cache-control': 'private, no-store' } });
  } catch { return none(); }
}
