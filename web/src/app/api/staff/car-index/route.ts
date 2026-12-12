import { realUser } from '@/server/portal/data';
import { door } from '@/server/door';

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
