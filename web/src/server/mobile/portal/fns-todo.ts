import 'server-only';
import type { PortalFn } from './fns';

// REQ-842 slice 2: named portal buttons of this area (see ./fns.ts). One line each: the app's name, the website's action.
// The two record forms take the website's FormData: the app's fields go in as they are (form()).
const form = (p: Record<string, unknown>) => { const f = new FormData(); for (const [k, v] of Object.entries(p)) if (v !== null && v !== undefined) f.set(k, String(v)); return f; };

export const FNS: Record<string, PortalFn> = {
  'todo.guided': async (p) => (await import('@/server/actions/guided')).guidedAct(p.action as never, p.p as never, p.refresh as never),
  'todo.docReviewLoad': async (p) => (await import('@/server/actions/guided')).docReviewLoad(p.booking as never),
  'todo.docView': async (p) => (await import('@/server/actions/doc-view')).docViewOpen(p.upload as never, p.call as never),
  'todo.acceptCard': async (p) => (await import('@/server/actions/card-name')).acceptCardName(p.booking as never, p.reason as never),
  'todo.handoverBookingId': async (p) => (await import('@/server/actions/self-handover')).handoverBookingId(p.number as never),
  'todo.manualPayment': async (p) => (await import('@/server/actions/manual-records')).recordManualPayment(form(p)),
  'todo.manualPaymentVoid': async (p) => (await import('@/server/actions/manual-records')).voidManualPayment(p.id as never, p.reason as never, p.refresh as never),
  'todo.paperSignature': async (p) => (await import('@/server/actions/manual-records')).recordPaperSignature(form(p)),
  'todo.paperSignatureVoid': async (p) => (await import('@/server/actions/manual-records')).voidPaperSignature(p.id as never, p.reason as never, p.refresh as never)
};
