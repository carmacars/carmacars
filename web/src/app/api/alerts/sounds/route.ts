import { NextResponse } from 'next/server';
import { currentUser } from '@/server/portal/data';
import { rolesOf } from '@/server/door';
import { rpc } from '@/lib/db/repo';

const SR = { role: 'service_role' as const };

// REQ-724 (migration 5540): the marks the Admin and staff tabs compare to play a sound (features/sounds). Admins hear
// every lead, visitor and customer chat message; office staff those not assigned to someone else; field staff only
// their own notifications. Marks are opaque ids; no names or messages leave here.
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'no-store' };
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({}, { status: 401, headers: H });
  const roles = await rolesOf(user.id);
  const scope = roles.admin ? 'admin' : roles.va ? 'office' : roles.field ? 'self' : null;
  if (!scope) return NextResponse.json({}, { status: 403, headers: H });
  const d = await rpc('server_sound_marks', { p_user: user.id, p_scope: scope }, SR).catch(() => null);
  return NextResponse.json(d ?? {}, { headers: H });
}
