import { NextResponse } from 'next/server';
import { waRelayAuthorized } from '@/server/job-auth';
import { rpc } from '@/lib/db/repo';

// REQ-1203 (7225): requests for a partner's car, to be posted in that partner's WhatsApp group by the poster on the server
// (infra/vps/wa-relay). GET: the posts due now, { posts: [{ id, group, text }] }. The text holds only the car and the dates.
// POST { id, ok, error }: the poster's answer for one post. Same token as the staff intake, no other job reachable.
export const dynamic = 'force-dynamic';
const SR = { role: 'service_role' as const };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: Request): Promise<Response> {
  if (!(await waRelayAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  const posts = await rpc('server_partner_wa_pending', {}, SR);
  return NextResponse.json({ posts }, { headers: { 'cache-control': 'no-store' } });
}

export async function POST(req: Request): Promise<Response> {
  if (!(await waRelayAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  const b = (await req.json().catch(() => null)) as { id?: unknown; ok?: unknown; error?: unknown } | null;
  if (!b || typeof b.id !== 'string' || !UUID.test(b.id) || typeof b.ok !== 'boolean') return NextResponse.json({ ok: false, error: 'bad request' }, { status: 400 });
  await rpc('server_partner_wa_done', { p_id: b.id, p_ok: b.ok, p_error: typeof b.error === 'string' ? b.error.slice(0, 200) : undefined }, SR);
  return NextResponse.json({ ok: true });
}
