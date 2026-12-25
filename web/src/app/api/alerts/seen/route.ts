import { NextResponse } from 'next/server';
import { currentUser } from '@/server/portal/data';
import { rpc } from '@/lib/db/repo';

// REQ-1366 (7600): the page a staff member has open reads the alerts that point at it, and the bell gets its new number.
// The database counts and marks only the signed-in person's own staff alerts.
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'no-store' };
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ n: null }, { status: 401, headers: H });
  const body = (await req.json().catch(() => null)) as { path?: unknown } | null;
  const path = typeof body?.path === 'string' ? body.path.slice(0, 2000) : '';
  const n = await rpc('server_alert_seen', { p_user: user.id, p_path: path }, { role: 'service_role' }).then(Number).catch(() => null);
  return NextResponse.json({ n }, { headers: H });
}
