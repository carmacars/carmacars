import 'server-only';
import type { PortalFn } from './fns';

// REQ-842 slice 2: named portal buttons of this area (see ./fns.ts). One line each: the app's name, the website's action.
// The phone buttons (features/phone/QuoButtons.tsx) call the website's /api/staff/phone handler; the app gets its status and answer.
const phoneRoute = () => import('@/app/api/staff/phone/route');
const carIndexRoute = () => import('@/app/api/staff/car-index/route');
const answer = async (r: Response) => ({ ok: true, data: { status: r.status, body: await r.json().catch(() => ({})) } });

export const FNS: Record<string, PortalFn> = {
  // Act on the staff portal goes through the assistant's door (features/admin/door.ts, DoorProvider kind="va")
  'common.va': async (p) => (await import('@/server/actions/va')).vaAct(String(p.action), (p.p ?? {}) as Record<string, unknown>),
  'common.phoneRead': async (p) => answer(await (await phoneRoute()).GET(new Request(`https://app.invalid/api/staff/phone?${new URLSearchParams(p as Record<string, string>)}`))),
  // REQ-1078: the staff car picker's facts (make, model, plate, car ID, owner, partner)
  'common.carIndex': async () => answer(await (await carIndexRoute()).GET(new Request('https://app.invalid/api/staff/car-index'))),
  // REQ-1356: the car of each row of a list, by its booking number or record id
  'common.carRefs': async (p) => answer(await (await carIndexRoute()).GET(new Request(`https://app.invalid/api/staff/car-index?refs=${(p.refs as string[]).map(encodeURIComponent).join()}`))),
  'common.phonePost': async (p) => answer(await (await phoneRoute()).POST(new Request('https://app.invalid/api/staff/phone', { method: 'POST', body: JSON.stringify(p) })))
};
