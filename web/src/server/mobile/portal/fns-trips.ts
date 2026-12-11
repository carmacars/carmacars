import 'server-only';
import type { PortalFn } from './fns';

// REQ-842 slice 2: named portal buttons of this area (see ./fns.ts). One line each: the app's name, the website's action.
// The website's GET routes the trips screens fetch (Bookings > Now's refresh, the address lookup) run here in the server
// as the signed-in person: the same route, the same checks.
const get = (load: () => Promise<{ GET: (req: Request) => Promise<Response> }>, path: string): PortalFn => async (p) => {
  const q = new URLSearchParams(Object.entries(p).filter(([, v]) => typeof v === 'string') as Array<[string, string]>);
  const r = await (await load()).GET(new Request(`http://localhost${path}?${q.toString()}`));
  const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  return r.ok ? { ok: true, data: j } : { ok: false, code: 'refused', message: String(j.error ?? 'Could not refresh') };
};

export const FNS: Record<string, PortalFn> = {
  'trips.bookingsNow': get(() => import('@/app/api/staff/bookings-now/route'), '/api/staff/bookings-now'),
  'trips.address': get(() => import('@/app/api/address/route'), '/api/address'),
  'trips.addressPlace': get(() => import('@/app/api/address/place/route'), '/api/address/place'),
  'trips.photoBase': async () => ({ ok: true, data: (await import('@/lib/photo')).photoUrl('x').slice(0, -1) }),
  'trips.availability': async (p) => {
    try {
      const [{ page }, { availQuery }] = await Promise.all([import('@/server/admin/api'), import('@/features/admin/availability')]);
      return { ok: true, data: await (await page('/admin/calendar')).read('fleet_availability', availQuery(p as Record<string, string | undefined>)) };
    } catch (e) {
      if (String((e as { digest?: unknown })?.digest ?? '').startsWith('NEXT_REDIRECT')) return { ok: false, code: 'forbidden', message: 'Only an Admin can see the calendar.' };
      return { ok: false, code: 'refused', message: e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '').slice(0, 200) : 'The availability could not be read' };
    }
  },
  'trips.insuranceDo': async (p) => (await import('@/server/actions/insurance')).insuranceDo(p.action as never, (p.p ?? {}) as never),
  'trips.supplyRead': async (p) => (await import('@/server/actions/supply')).supplyRead(p.what as never, (p.p ?? {}) as never),
  'trips.offersRead': async (p) => (await import('@/server/actions/offers')).offersRead(p.what as never, (p.p ?? {}) as never),
  'trips.createManualRental': async (p) => (await import('@/server/actions/supply')).createManualRental((p.p ?? {}) as never),
  'trips.deliveryDistance': async (p) => (await import('@/server/actions/supply')).deliveryDistance(String(p.placeId ?? ''), p.session as never),
  'trips.draftSave': async (p) => (await import('@/server/actions/supply')).draftSave(p as never),
  'trips.draftClose': async (p) => (await import('@/server/actions/supply')).draftClose(String(p.id ?? ''), p.status as never)
};
