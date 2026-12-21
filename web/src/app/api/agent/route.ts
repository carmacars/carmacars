import { agentOp } from '@/server/agents';
import { bearer, sha256Hex } from '@/features/api-access/tools';

// REQ-781 (6150): the office PC's three steps (alive, next, finish), each behind the agent's own API key (Admin > Settings > API
// access, an Admin account that is the agent of a role on Admin > Agents). The database checks the key, the role and the cap.
export const dynamic = 'force-dynamic';
const H = { 'content-type': 'application/json', 'cache-control': 'no-store' };

export async function POST(req: Request) {
  const secret = bearer(req.headers.get('authorization'));
  if (!secret) return new Response(JSON.stringify({ ok: false, error: 'Send the agent key as a Bearer token.' }), { status: 401, headers: H });
  const body = (await req.json().catch(() => null)) as { op?: unknown; args?: unknown } | null;
  const op = typeof body?.op === 'string' ? body.op : '';
  const args = body?.args && typeof body.args === 'object' && !Array.isArray(body.args) ? (body.args as Record<string, unknown>) : {};
  const r = await agentOp(await sha256Hex(secret), op, args, (req.headers.get('user-agent') ?? '').slice(0, 64));
  return new Response(JSON.stringify(r), { status: r.ok ? 200 : (r.status ?? 400), headers: H });
}
