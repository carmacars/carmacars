import { NextResponse } from 'next/server';
import { waRelayAuthorized } from '@/server/job-auth';
import { rpc } from '@/lib/db/repo';

// REQ-1218 (7294): the role agents' WhatsApp messages to the owners on the Agent desk's list, sent by the poster on the server
// (infra/vps/wa-relay). GET: { messages: [{ ids, to, text }] }, one per number. POST { ids, ok, error }: the poster's answer.
// Same token as the staff intake, no other job reachable.
export const dynamic = 'force-dynamic';
const SR = { role: 'service_role' as const };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: Request): Promise<Response> {
  if (!(await waRelayAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  await rpc('server_wa_link_seen', {}, SR).catch(() => null);   // REQ-1555: the link works
  const messages = await rpc('server_agent_wa_pending' as never, {} as never, SR);
  return NextResponse.json({ messages }, { headers: { 'cache-control': 'no-store' } });
}

export async function POST(req: Request): Promise<Response> {
  if (!(await waRelayAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  const b = (await req.json().catch(() => null)) as { ids?: unknown; ok?: unknown; error?: unknown } | null;
  const ids = Array.isArray(b?.ids) ? b.ids.filter((x): x is string => typeof x === 'string' && UUID.test(x)).slice(0, 20) : [];
  if (!b || !ids.length || typeof b.ok !== 'boolean') return NextResponse.json({ ok: false, error: 'bad request' }, { status: 400 });
  await rpc('server_agent_wa_done' as never, { p_ids: ids, p_ok: b.ok, p_error: typeof b.error === 'string' ? b.error.slice(0, 200) : undefined } as never, SR);
  return NextResponse.json({ ok: true });
}
