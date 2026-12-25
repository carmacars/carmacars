import 'server-only';
import { door, rolesOf } from '@/server/door';
import { rpc } from '@/lib/db/repo';
import { moverUrl } from '@/lib/movers';
import { photoUrl } from '@/lib/photo';
import { publicEnv } from '@/lib/public-env';
import { glanceView, type GlanceInput, type GlanceView } from '@/features/glance/model';

type Cut = { path: string; width: number; height: number };

// REQ-1123: the widgets' and the Live Activity's read (route `glance`). Each part is the same read its portal page makes
// (Admin To do's count, the staff Today list's check-ins and check-outs, the renter home's trip clock, the owner home's
// month so far), so a widget never says something the page does not. A part that fails is left out; the rest still show.
export async function glanceFor(u: { id: string; email: string; aal: 'aal1' | 'aal2' }): Promise<GlanceView> {
  const roles = await rolesOf(u.id);
  const staffish = roles.admin || roles.staff || roles.field || !!roles.va;
  const week = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const [need, handovers, mine, month, home, incident, dash, paid, sales, live] = await Promise.all([
    roles.admin
      ? door<import('@/features/admin/todo/types').Todo>(u.id, 'ops_read', 'admin_todo', {}, u.aal)
          .then(async (d) => (await import('@/features/admin/todo/need')).needCount(d)).catch(() => null)
      : Promise.resolve(null),
    staffish ? door<NonNullable<GlanceInput['handovers']>>(u.id, 'ops_read', 'handovers_today', {}, u.aal).catch(() => null) : Promise.resolve(null),
    roles.renter
      ? import('./renter-views').then((m) => m.homeView({ id: u.id, email: u.email }))
          .then((h) => ({ trip: h.hero?.clock ? { number: h.hero.number, car: h.hero.car, label: h.hero.clock.label, until: h.hero.clock.until } : null, loyalty: h.loyalty })).catch(() => null)
      : Promise.resolve(null),
    roles.owner
      ? import('@/server/owner/data').then((d) => d.ownerMonthToDate({ id: u.id, email: u.email }))
          .catch(() => null)
      : Promise.resolve(null),
    // REQ-1191: the owner's cars out now (by their status), for the Live Activity
    roles.owner ? import('@/server/owner/data').then((d) => d.ownerHome({ id: u.id, email: u.email } as never)).catch(() => null) : Promise.resolve(null),
    // REQ-1191: a renter's open accident or breakdown with the report still owed (migration 7342)
    roles.renter ? import('@/lib/db/repo').then((m) => m.rpc('server_renter_open_incident', { p_user: u.id }, { role: 'service_role' })).then((r) => (r as unknown as NonNullable<GlanceInput['incident']> | null) ?? null).catch(() => null) : Promise.resolve(null),
    // the board (REQ-1123, Dec 24): the Admin overview's figures, the week's money by the same rule as its "Cash in", a salesperson's own figures
    roles.admin ? door<NonNullable<GlanceInput['dash']>>(u.id, 'admin_read', 'dashboard', {}, u.aal).catch(() => null) : Promise.resolve(null),
    roles.admin
      ? door<{ rows: Array<{ processed_at: string; amount_cents: number }>; count: number }>(u.id, 'admin_list', 'payments', { eq: { status: 'succeeded', kind: ['charge', 'capture'] }, gte: { processed_at: week }, order: 'processed_at', limit: 500 }, u.aal)
          // more than one page would draw a wrong total: then no chart
          .then((r) => (r.count > r.rows.length ? null : r.rows.map((x) => ({ at: x.processed_at, cents: Number(x.amount_cents) })))).catch(() => null)
      : Promise.resolve(null),
    !roles.admin && (roles.va === 'sales' || roles.va_functions?.includes('sales')) ? door<NonNullable<GlanceInput['sales']> | { leads_open: false }>(u.id, 'ops_read', 'sales_dashboard', {}, u.aal)
          .then((x) => ('month' in x ? x : null)).catch(() => null) : Promise.resolve(null),
    // REQ-1364: the clocks of the Dynamic Island card (migration 7583); an Admin's card reads the handovers above
    roles.admin ? Promise.resolve(null) : import('@/lib/db/repo').then((m) => m.rpc('server_live_facts', { p_user: u.id }, { role: 'service_role' })).then((r) => r as unknown as GlanceInput['live']).catch(() => null)]);
  const earned = month ? (await import('@/features/owner/now')).earnedThisMonth(month) : null;
  const carsOut = home ? home.vehicles.filter((v) => v.status === 'on_rent').map((v) => v.name) : null;
  const trip = mine?.trip ?? null;
  // REQ-1369: the cutouts of the cars the widget names (migration 7632); without them it draws icons
  const vehicles = home?.vehicles ?? [];
  const pics = await rpc('server_widget_cars', { p_bookings: [...(handovers ?? []).map((h) => h.booking_number), ...(trip ? [trip.number] : [])], p_vehicles: vehicles.map((v) => v.vehicle_id) }, { role: 'service_role' })
    .then((x) => {
      const got = x as unknown as { cars: Record<string, Cut>; stage: Cut | null };
      const pic = (c: Cut) => ({ url: moverUrl(c.path, publicEnv.appUrl, photoUrl), width: c.width, height: c.height });
      const key = (k: string) => { const v = vehicles.find((x) => x.vehicle_id === k); return v ? `v:${v.name}` : k; };
      return { stage: got.stage ? pic(got.stage) : null, cars: Object.fromEntries(Object.entries(got.cars).map(([k, c]) => [key(k), pic(c)])) };
    }).catch(() => null);
  return glanceView({ now: new Date().toISOString(), roles: { admin: roles.admin, staff: staffish && !roles.admin, owner: roles.owner, renter: roles.renter }, need, handovers, trip, earned, carsOut, incident, dash, paid, sales, live, ownerTrips: month?.in_progress ?? null, ownerCars: home?.vehicles.length ?? null, pics, rewards: mine?.loyalty ? { points: mine.loyalty.points, tier: mine.loyalty.tier, line: mine.loyalty.ladder?.line ?? '' } : null });
}

/** REQ-1364: the same view for the server's own job (live-activity-push.ts), cards only. It reads no staff page: a portal read counts
 *  as the person's own activity, which the inactivity lock goes by. It throws when a part cannot be read, so a card is left as
 *  it is rather than ended. */
export async function liveGlanceFor(u: { id: string; email: string }): Promise<GlanceView> {
  const { rpc } = await import('@/lib/db/repo');
  const SR = { role: 'service_role' as const };
  const live = (await rpc('server_live_facts', { p_user: u.id }, SR)) as unknown as NonNullable<GlanceInput['live']> & { roles: GlanceInput['roles']; handovers: NonNullable<GlanceInput['handovers']> };
  const { admin, staff, owner, renter } = live.roles;
  const [home, incident, owned, month] = await Promise.all([
    renter && !admin ? import('./renter-views').then((m) => m.homeView({ id: u.id, email: u.email })) : null,
    renter && !admin ? rpc('server_renter_open_incident', { p_user: u.id }, SR).then((r) => r as unknown as GlanceInput['incident']) : null,
    owner && !admin ? import('@/server/owner/data').then((d) => d.ownerHome({ id: u.id, email: u.email } as never)) : null,
    owner && !admin ? import('@/server/owner/data').then((d) => d.ownerMonthToDate({ id: u.id, email: u.email })) : null]);
  const clock = home?.hero?.clock;
  return glanceView({ now: new Date().toISOString(), roles: { admin, staff: staff && !admin, owner, renter }, need: null, handovers: live.handovers, live, incident, earned: null,
    trip: clock ? { number: home!.hero!.number, car: home!.hero!.car, label: clock.label, until: clock.until } : null,
    carsOut: owned?.vehicles.filter((v) => v.status === 'on_rent').map((v) => v.name) ?? null, ownerTrips: month?.in_progress ?? null });
}
