import { NextResponse } from 'next/server';
import { currentUser } from '@/server/portal/data';
import { rolesOf, sessionAal } from '@/server/door';
import { visitorPulse } from '@/server/pulse';

// The visitor pulse's refresh (migration 5680, REQ-677): the portals' home pages ask every 30 seconds. Admin, staff, field,
// owners and investors; the answer holds cities and counts only, no one is named. The database checks the caller again.
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'no-store' };

export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: 'Sign in first' }, { status: 401, headers: H });
  const roles = await rolesOf(user.id).catch(() => null);
  if (!roles || !(roles.admin || roles.staff || roles.field || roles.va || roles.owner || roles.investor)) return NextResponse.json({ error: 'Not available' }, { status: 403, headers: H });
  try {
    return NextResponse.json(await visitorPulse(user.id, await sessionAal()), { headers: H });
  } catch (e) {
    const msg = e instanceof Error ? e.message : '';
    if (/only|two-step|second/i.test(msg)) return NextResponse.json({ error: msg.slice(0, 200) }, { status: 403, headers: H });
    console.error('visitor pulse', e);
    return NextResponse.json({ error: 'The visitors could not be read' }, { status: 503, headers: H });
  }
}
