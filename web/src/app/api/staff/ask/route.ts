import { NextResponse } from 'next/server';
import { currentUser } from '@/server/portal/data';
import { door, rolesOf } from '@/server/door';

// The open questions of this person (REQ-1560), for the full-screen page of the Admin and staff portals. Who sees which one is
// the database's answer (server_agent_questions, 8011).
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'no-store' };
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: 'Sign in first' }, { status: 401, headers: H });
  const roles = await rolesOf(user.id).catch(() => null);
  if (!roles) return NextResponse.json({ error: 'The questions could not be read' }, { status: 503, headers: H });
  if (!(roles.admin || roles.staff || roles.field || roles.va)) return NextResponse.json({ error: 'Not available' }, { status: 403, headers: H });
  try { return NextResponse.json({ questions: await door(user.id, 'ops_read', 'ask_list', {}) }, { headers: H }); }
  catch (e) {
    console.error('agent questions', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'The questions could not be read' }, { status: 503, headers: H });
  }
}
