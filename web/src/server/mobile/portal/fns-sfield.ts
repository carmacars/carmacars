import 'server-only';
import type { PortalFn } from './fns';

// REQ-844 slice 3: named portal buttons of this staff area (see ./fns.ts). One line each: the app's name, the website's action.
// A step with a file arrives as { name, type, b64 } and goes to the action as the File the website's form sends.
const s = (v: unknown) => String(v ?? '');
const fileOf = (f: unknown) => { const x = f as { name?: string; type?: string; b64?: string } | null; return x?.b64 ? new File([Buffer.from(x.b64, 'base64')], s(x.name) || 'photo.jpg', { type: s(x.type) || 'image/jpeg' }) : null; };
const form = (fields: Record<string, string>, file: File | null, key: string) => { const fd = new FormData(); for (const [k, v] of Object.entries(fields)) fd.set(k, v); if (file) fd.set(key, file); return fd; };

export const FNS: Record<string, PortalFn> = {
  'sfield.act': async (p) => (await import('@/server/actions/field')).fieldAct(p.action as never, (p.p ?? {}) as Record<string, unknown>),
  'sfield.work': async (p) => (await import('@/server/actions/field-work')).fieldWork(form({ action: s(p.action), p: JSON.stringify(p.p ?? {}) }, fileOf(p.file), 'file')),
  'sfield.payIdentity': async (p) => (await import('@/server/actions/field-work')).payIdentitySave(form({ legal_name: s(p.legal_name), email: s(p.email), phone: s(p.phone), sin: s(p.sin) }, fileOf(p.cheque), 'cheque')),
  'sfield.trayAssign': async (p) => (await import('@/server/actions/self-handover')).trayAssign({ ids: ((p.ids ?? []) as unknown[]).map(s), booking: s(p.booking), kind: p.kind === 'return' ? 'return' : 'pickup', angle: s(p.angle) }),
  'sfield.trayWaiting': async (p) => ({ ok: true, data: await (await import('@/server/actions/self-handover')).trayWaiting(s(p.booking), p.kind === 'return' ? 'return' : 'pickup') }),
  'sfield.helpFind': async (p) => (await import('@/server/actions/field-work')).helpFind(s(p.q)),
  'sfield.licenceLoad': async (p) => (await import('@/server/actions/field-licence')).fieldLicenceLoad(s(p.job)),
  'sfield.docView': async (p) => (await import('@/server/actions/doc-view')).docViewOpen(s(p.upload), p.call as never),
  'sfield.availability': async (p) => (await import('@/server/actions/field-shifts')).saveAvailability((p.slots ?? []) as string[], s(p.note)),
  'sfield.cardRequest': async (p) => (await import('@/server/actions/offers')).startCardRequest(p as never),
  'sfield.cardState': async () => (await import('@/server/actions/card-state')).cardPaymentsNow(),
  // RenterHelp's QR: the same library and settings the website's button draws it with (the app has no QR module)
  'sfield.qr': async (p) => { const q = (await import('qrcode-generator')).default(0, 'M'); q.addData(s(p.url)); q.make(); return { svg: q.createSvgTag({ cellSize: 6, margin: 2, scalable: true }) }; }
};
