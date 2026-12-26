import 'server-only';
import { doorOf } from '@/features/mobile-api/portal-door';
import { PORTAL_FNS } from './fns';
import { Refused } from './form';

// REQ-842: a button of a portal page in the app (Admin, staff) runs the server action the website's button runs:
// opsAct, adminAct, adminSaveRow, adminPreview, opsRead, or a named one in ./fns.ts. The call runs as the signed-in
// person (src/server/mobile/context.ts), so the action and the database make exactly the website's checks.
export type ActKind = 'ops' | 'admin' | 'save' | 'preview' | 'opsread' | 'fn';

const myRoles = async () => {
  const user = await (await import('@/server/portal/data')).currentUser();
  return user ? (await import('@/server/door')).rolesOf(user.id) : null;
};

export async function portalAct(kind: ActKind, action: string, p: Record<string, unknown>, key?: string | null, extra?: Record<string, unknown>): Promise<unknown> {
  if (kind === 'ops') return (await import('@/server/actions/ops')).opsAct(action, p);
  if (kind === 'opsread') return (await import('@/server/actions/ops')).opsRead(action as never, p);
  if ((kind === 'admin' || kind === 'preview') && doorOf(kind, await myRoles()) === 'va') {
    const va = await import('@/server/actions/va');
    return kind === 'admin' ? va.vaAct(action, p) : va.vaPreview(action as never, p);
  }
  if (kind === 'admin') return (await import('@/server/actions/admin-portal')).adminAct(action, p);
  if (kind === 'save') return (await import('@/server/actions/admin-portal')).adminSaveRow(action, p, key ?? null, extra ?? {});
  if (kind === 'preview') return (await import('@/server/actions/admin-portal')).adminPreview(action as never, p);
  const f = Object.hasOwn(PORTAL_FNS, action) ? PORTAL_FNS[action] : undefined;
  if (!f) return { ok: false, code: 'not_found', message: 'This step is not in the app yet.' };
  try { return await f(p); } catch (e) {
    if (e instanceof Refused) return { ok: false, code: 'invalid', message: e.message };
    throw e;
  }
}
