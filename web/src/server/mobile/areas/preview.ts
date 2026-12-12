import 'server-only';
import type { AreaHandlers } from '../routes';
import { fail, me, ok } from '../util';

// REQ-1003: the app's quick switcher (More > Preview as, Admins only). The database checks the Admin and the demo
// account and writes the audit log (src/server/view-as-demo.ts); the token answered is the same signed "view as" the
// website keeps in its cookie, sent back by the app on each call (X-CC-View-As) while the preview lasts (30 minutes).
export const PREVIEW_H: AreaHandlers<'admin.preview'> = {
  'admin.preview': async (c) => {
    const { adminGate } = await import('@/server/admin/data');
    const u = me(c);
    const gate = await adminGate({ id: u.id, email: u.email });
    if (!gate.admin) return fail('forbidden', 'Only an Admin can preview other portals.', 403);
    if (gate.two_step_required && u.aal !== 'aal2') return fail('two_step', 'Finish two-step sign-in first.', 403);
    const r = await (await import('@/server/view-as-demo')).startDemo(u.id, c.body.demo);
    return r.ok ? ok({ token: r.token, label: r.label, name: r.name, home: r.home }) : fail('unavailable', r.message, 409);
  }
};
