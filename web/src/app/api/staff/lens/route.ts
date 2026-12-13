import { NextResponse } from 'next/server';
import { currentUser } from '@/server/portal/data';
import { door, rolesOf, sessionAal } from '@/server/door';
import { lensStateStale, openCopy } from '@/server/lens';
import { foreignOrigin } from '@/lib/security/same-origin';

// Lens for staff (REQ-1096, REQ-1097): recordings, heat maps, the overview and a live visitor's page. Admins, customer
// service and Sales only, as Live visitors (the database checks it again: app.assert_live_staff). The copies are unpacked
// and cleaned here (server/lens.ts) so a screen never draws what was stored as it is.
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'no-store' };
const READS = new Set(['lens_overview', 'lens_recordings', 'lens_recording', 'lens_heatmap', 'lens_snapshot', 'lens_frame', 'lens_pages']);
const ACTS = new Set(['lens_watch', 'lens_unwatch']);
const msg = (e: unknown) => (e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '').slice(0, 200) : 'Something went wrong');

async function who() {
  const user = await currentUser();
  if (!user) return null;
  const roles = await rolesOf(user.id);
  if (!roles.admin && !roles.va) return null;
  return { user, admin: roles.admin, aal: await sessionAal() };
}

export async function GET(req: Request) {
  const w = await who();
  if (!w) return NextResponse.json({ error: 'Sign in first' }, { status: 401, headers: H });
  const u = new URL(req.url);
  const what = u.searchParams.get('what') ?? '';
  if (!READS.has(what)) return NextResponse.json({ error: 'Unknown read' }, { status: 400, headers: H });
  const p: Record<string, unknown> = {};
  for (const k of ['view', 'session', 'path', 'device', 'days', 'kind', 'since', 'limit']) { const v = u.searchParams.get(k); if (v) p[k] = v; }
  try {
    const d = (await door(w.user.id, w.admin ? 'admin_read' : 'va_read', what, p, w.aal)) as Record<string, unknown>;
    if (what === 'lens_snapshot' || what === 'lens_frame') {
      const { z, ...rest } = d as { z?: string } & Record<string, unknown>;
      return NextResponse.json({ ...rest, html: openCopy(z) }, { headers: H });
    }
    return NextResponse.json(d, { headers: H });
  } catch (e) { return NextResponse.json({ error: msg(e) }, { status: 403, headers: H }); }
}

export async function POST(req: Request) {
  if (foreignOrigin(req.headers.get('origin'), req.headers.get('host'), req.headers.get('sec-fetch-site'))) return NextResponse.json({ error: 'Not permitted' }, { status: 403, headers: H });
  const w = await who();
  if (!w) return NextResponse.json({ error: 'Sign in first' }, { status: 401, headers: H });
  const b = (await req.json().catch(() => null)) as ({ action?: string } & Record<string, unknown>) | null;
  if (!b?.action || !ACTS.has(b.action)) return NextResponse.json({ error: 'Unknown action' }, { status: 400, headers: H });
  const { action, ...p } = b;
  try {
    const out = await door(w.user.id, w.admin ? 'admin_do' : 'va_do', action, p, w.aal);
    lensStateStale();
    return NextResponse.json(out, { headers: H });
  } catch (e) { return NextResponse.json({ error: msg(e) }, { status: 400, headers: H }); }
}
