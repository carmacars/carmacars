import { realUser } from '@/server/portal/data';
import { door } from '@/server/door';
import { rpc } from '@/lib/db/repo';

// REQ-1078: every real car with its make, model, year, plate, car code, fleet number and who owns it, for the staff car
// pickers (the database allows Admin, assistants and field staff only). Read only.
// REQ-1356: with ?refs= (booking numbers or record ids, at most 100) the car of each: {ref: car id} (public.car_refs, staff
// only). A GET, so it also works while an Admin views as a person (src/lib/security/view-as-guard.ts refuses every write).
export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
  const asked = new URL(req.url).searchParams.get('refs');
  const refs = asked?.split(',') ?? [];
  if (refs.length > 100 || !refs.every((r) => /^[\w-]{1,40}$/.test(r))) return new Response('Bad request', { status: 400 });
  const user = await realUser();
  if (!user) return new Response('Not found', { status: 404 });
  try {
    if (asked !== null) return Response.json({ ok: true, cars: await rpc('car_refs', { p_user: user.id, p_refs: refs }, { role: 'service_role', skipViewAs: true }) }, { headers: { 'cache-control': 'private, no-store' } });
    const cars = await door<unknown[]>(user.id, 'ops_read', 'car_index', {});
    return Response.json({ ok: true, cars }, { headers: { 'cache-control': 'private, max-age=60' } });
  } catch { return new Response('Not found', { status: 404 }); }
}
