import 'server-only';
import { door, rolesOf } from '@/server/door';
import { glanceView, type GlanceInput, type GlanceView } from '@/features/glance/model';

// REQ-1123: the widgets' and the Live Activity's read (route `glance`). Each part is the same read its portal page makes
// (Admin To do's count, the staff Today list's check-ins and check-outs, the renter home's trip clock, the owner home's
// month so far), so a widget never says something the page does not. A part that fails is left out; the rest still show.
export async function glanceFor(u: { id: string; email: string; aal: 'aal1' | 'aal2' }): Promise<GlanceView> {
  const roles = await rolesOf(u.id);
  const staffish = roles.admin || roles.staff || roles.field || !!roles.va;
  const [need, handovers, trip, earned, carsOut, incident] = await Promise.all([
    roles.admin
      ? door<import('@/features/admin/todo/types').Todo>(u.id, 'ops_read', 'admin_todo', {}, u.aal)
          .then(async (d) => (await import('@/features/admin/todo/need')).needCount(d)).catch(() => null)
      : Promise.resolve(null),
    staffish ? door<NonNullable<GlanceInput['handovers']>>(u.id, 'ops_read', 'handovers_today', {}, u.aal).catch(() => null) : Promise.resolve(null),
    roles.renter
      ? import('./renter-views').then((m) => m.homeView({ id: u.id, email: u.email }))
          .then((h) => (h.hero?.clock ? { number: h.hero.number, car: h.hero.car, label: h.hero.clock.label, until: h.hero.clock.until } : null)).catch(() => null)
      : Promise.resolve(null),
    roles.owner
      ? import('@/server/owner/data').then((d) => d.ownerMonthToDate({ id: u.id, email: u.email }))
          .then(async (m) => (m ? (await import('@/features/owner/now')).earnedThisMonth(m) : null)).catch(() => null)
      : Promise.resolve(null),
    // REQ-1191: the owner's cars out now (by their status), for the Live Activity
    roles.owner ? import('@/server/owner/data').then((d) => d.ownerHome({ id: u.id, email: u.email } as never)).then((h) => (h ? h.vehicles.filter((v) => v.status === 'on_rent').map((v) => v.name) : null)).catch(() => null) : Promise.resolve(null),
    // REQ-1191: a renter's open accident or breakdown with the report still owed (migration 7342)
    roles.renter ? import('@/lib/db/repo').then((m) => m.rpc('server_renter_open_incident', { p_user: u.id }, { role: 'service_role' })).then((r) => (r as unknown as NonNullable<GlanceInput['incident']> | null) ?? null).catch(() => null) : Promise.resolve(null)]);
  return glanceView({ now: new Date().toISOString(), roles: { admin: roles.admin, staff: staffish && !roles.admin, owner: roles.owner, renter: roles.renter }, need, handovers, trip, earned, carsOut, incident });
}
