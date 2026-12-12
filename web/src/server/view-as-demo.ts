import 'server-only';
import { rpc, DbError } from '@/lib/db/repo';
import { demoOf, type DemoKey } from '@/features/view-as/demo';
import { PORTAL_HOME, viewAsCookieValue, type ViewPortal, type VaFn } from '@/server/view-as';

// REQ-1003: one tap into a demo account's portal (the website's Admin top bar and the app's More > Preview as). The demo
// account is looked up by its address (src/features/view-as/demo.ts), then the database starts the view exactly as
// Admin > Portals does (app.view_as_start, 0036: the Admin, the account, the portal, and a line in the audit log).
// Read only, as every "view as".
const SR = { role: 'service_role' as const, skipViewAs: true };
export type DemoStart = { ok: true; token: string; name: string; label: string; portal: ViewPortal; home: string } | { ok: false; message: string };

export async function startDemo(adminId: string, key: DemoKey): Promise<DemoStart> {
  const d = demoOf(key);
  if (!d?.as) return { ok: false, message: 'Choose a portal to preview.' };
  let last = 'The demo account for this portal is not set up on this server yet.';
  for (const email of d.as.emails) {
    const id = (await rpc('server_user_by_email', { p_email: email }, SR).catch(() => null)) as unknown as string | null;
    if (!id) continue;
    try {
      const v = (await rpc('server_view_as_start', { p_admin: adminId, p_target: id, p_portal: d.as.portal, p_fn: d.as.fn ?? undefined }, SR)) as unknown as
        { user_id: string; email: string; name: string; portal: ViewPortal; function: VaFn | null };
      return { ok: true, token: await viewAsCookieValue(adminId, v), name: v.name, label: d.label, portal: v.portal, home: PORTAL_HOME[v.portal] };
    } catch (e) {
      last = e instanceof DbError ? e.message : 'That preview could not be opened.';
    }
  }
  return { ok: false, message: last };
}
