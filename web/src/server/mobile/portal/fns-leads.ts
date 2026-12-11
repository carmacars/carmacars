import 'server-only';
import type { PortalFn } from './fns';

// REQ-842 slice 2: named portal buttons of this area (see ./fns.ts). One line each: the app's name, the website's action.
// leads.phone is the website's /api/staff/phone POST (the Call and Text buttons, renter notes), called in the server as the
// signed-in person: the same checks, the masked number found by the server (REQ-613).
const phone: PortalFn = async (p) => {
  const { POST } = await import('@/app/api/staff/phone/route');
  const r = await POST(new Request('http://localhost/api/staff/phone', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(p) }));
  const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  return r.ok ? { ok: true, data: j } : { ok: false, code: 'refused', message: String(j.error ?? j.message ?? 'Not done. Try again.') };
};

export const FNS: Record<string, PortalFn> = {
  'leads.act': async (p) => (await import('@/server/actions/sales-leads')).leadAct(String(p.action ?? ''), (p.p ?? {}) as never),
  'leads.context': async (p) => (await import('@/server/actions/sales-leads')).leadContextRead(String(p.lead ?? '')),
  'leads.meeting': async (p) => (await import('@/server/actions/meetings')).meetingAct(String(p.action ?? ''), (p.p ?? {}) as never),
  'leads.phone': phone
};
