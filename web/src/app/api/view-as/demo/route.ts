import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { adminGate } from '@/server/admin/data';
import { startDemo } from '@/server/view-as-demo';
import { demoOf, type DemoKey } from '@/features/view-as/demo';
import { viewAsCookieOptions } from '@/server/view-as';
import { VIEW_AS_COOKIE, VIEW_AS_UI_COOKIE } from '@/lib/security/view-as-guard';

// REQ-1003: the Admin's quick switcher ("Preview as" in the Admin top bar): one tap into a demo account's portal, read
// only, or the public site as a visitor sees it. The same checks as /api/view-as/start (a form from this site, an Admin,
// two-step sign-in when it is required), then the database starts the view (app.view_as_start, with the audit log).
export const dynamic = 'force-dynamic';
const to = (path: string) => new NextResponse(null, { status: 303, headers: { location: path, 'cache-control': 'no-store' } });

export async function POST(req: Request) {
  const origin = req.headers.get('origin');
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  if (origin && (() => { try { return new URL(origin).host !== host; } catch { return true; } })()) return new NextResponse('Forbidden', { status: 403 });
  const a = await auth();
  const admin = await a.currentUser();
  if (!admin) return to('/sign-in?next=/admin');
  const gate = await adminGate(admin);
  if (!gate.admin) return to('/admin/no-access');
  if (gate.two_step_required && (await a.assurance()) !== 'aal2') return to('/two-step?next=/admin');
  const key = String((await req.formData()).get('demo') ?? '');
  const d = demoOf(key);
  if (!d) return to('/admin');
  if (d.path) {
    // the public site: any view ends first; public pages are the same for a visitor whether or not they are signed in
    const res = to(d.path);
    res.cookies.delete(VIEW_AS_COOKIE); res.cookies.delete(VIEW_AS_UI_COOKIE);
    return res;
  }
  const r = await startDemo(admin.id, key as DemoKey);
  if (!r.ok) return to(`/admin/portals?error=${encodeURIComponent(r.message)}`);
  const res = to(r.home);
  const opts = viewAsCookieOptions();
  res.cookies.set(VIEW_AS_COOKIE, r.token, opts);
  res.cookies.set(VIEW_AS_UI_COOKIE, `Demo ${r.label} (${r.name})`, { ...opts, httpOnly: false });
  return res;
}
