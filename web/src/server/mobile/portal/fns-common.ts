import 'server-only';
import type { PortalFn } from './fns';
import { formOf } from './form';

// REQ-842 slice 2: named portal buttons of this area (see ./fns.ts). One line each: the app's name, the website's action.
// The phone buttons (features/phone/QuoButtons.tsx) call the website's /api/staff/phone handler; the app gets its status and answer.
const phoneRoute = () => import('@/app/api/staff/phone/route');
const carIndexRoute = () => import('@/app/api/staff/car-index/route');
const answer = async (r: Response) => ({ ok: true, data: { status: r.status, body: await r.json().catch(() => ({})) } });

/** REQ-844: the pages' own forms (<form action={serverAction}>), by the action's name. Each ends in a redirect: its page comes back as `next`. */
const FORMS: Record<string, (bound: unknown[], f: FormData) => Promise<void>> = {
  writeWeekDrafts: async (_b, f) => (await import('@/server/actions/ads')).writeWeekDrafts(f),
  updateBugReport: async ([id], f) => (await import('@/server/actions/bug-reports')).updateBugReport(String(id), f)
};
async function formAction(p: Record<string, unknown>) {
  const { boundArgs } = await import('../screen');
  const a = (p.action ?? {}) as { name?: unknown; bound?: unknown };
  const run = typeof a.name === 'string' && Object.hasOwn(FORMS, a.name) ? FORMS[a.name] : undefined;
  // arguments the page bound come back with their signature, unchanged, or the form is refused
  const bound = !run ? null : a.bound === undefined && a.name !== 'updateBugReport' ? [] : boundArgs(a, String(a.name));
  if (!run || !bound) return { ok: false, message: 'This form cannot be sent from the app. Open the page again.' };
  try { await run(bound, formOf(Object.fromEntries(Object.entries((p.values ?? {}) as Record<string, unknown>).filter(([k, v]) => !(k.includes('\n') && v === '')).map(([k, v]) => [k.split('\n')[0]!, v])))); return { ok: true, data: { next: null } }; }
  catch (e) {
    const d = (e as { digest?: unknown } | null)?.digest;
    if (typeof d === 'string' && d.startsWith('NEXT_REDIRECT')) return { ok: true, data: { next: d.split(';')[2] ?? null } };
    throw e;
  }
}

export const FNS: Record<string, PortalFn> = {
  'common.formAction': formAction,
  // Act on the staff portal goes through the assistant's door (features/admin/door.ts, DoorProvider kind="va")
  'common.va': async (p) => (await import('@/server/actions/va')).vaAct(String(p.action), (p.p ?? {}) as Record<string, unknown>),
  'common.phoneRead': async (p) => answer(await (await phoneRoute()).GET(new Request(`https://app.invalid/api/staff/phone?${new URLSearchParams(p as Record<string, string>)}`))),
  // REQ-1078: the staff car picker's facts (make, model, plate, car ID, owner, partner)
  'common.carIndex': async () => answer(await (await carIndexRoute()).GET(new Request('https://app.invalid/api/staff/car-index'))),
  // REQ-1356: the car of each row of a list, by its booking number or record id
  'common.carRefs': async (p) => answer(await (await carIndexRoute()).GET(new Request(`https://app.invalid/api/staff/car-index?refs=${(p.refs as string[]).map(encodeURIComponent).join()}`))),
  'common.phonePost': async (p) => answer(await (await phoneRoute()).POST(new Request('https://app.invalid/api/staff/phone', { method: 'POST', body: JSON.stringify(p) })))
};
