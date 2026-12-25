import 'server-only';
import type { PortalFn } from './fns';

// REQ-844 slice 3: named portal buttons of this staff area (see ./fns.ts). One line each: the app's name, the website's action.
const s = (v: unknown) => String(v ?? '');
export const FNS: Record<string, PortalFn> = {
  'sself.homeAddress': async (p) => (await import('@/server/actions/home-address')).saveHomeAddress(p.portal as never, s(p.address), s(p.postal)),
  'sself.payDetails': async (p) => (await import('@/server/actions/staff-pay')).savePayDetails(p.portal as never, p.input as never),
  // the app gets only `data` of an answer (features/mobile-api/respond.ts): an action that answers beside it is wrapped here
  'sself.signNow': async () => { const r = await (await import('@/server/actions/onboarding-now')).agreementSignNow(); return r.ok ? { ok: true, data: { href: r.href } } : r; },
  'sself.taskDone': async (p) => (await import('@/server/actions/welcome')).welcomeTaskDone(s(p.id)),
  'sself.restore': async (p) => { const r = await (await import('@/server/actions/staff-restore')).requestStaffRestore(s(p.token)); return r.ok ? { ok: true, data: { message: r.message } } : r; },
  'sself.dataFix': async (p) => (await import('@/server/actions/data-checks')).saveDataFix(s(p.kind), s(p.audience), p.values as never),
  'sself.dataAnswer': async (p) => (await import('@/server/actions/data-checks')).answerDataCheck(s(p.key), p.action as never, p.reason as never),
  'sself.primarySwap': async (p) => (await import('@/server/actions/guided')).guidedAct('primary_swap_decide', { booking: p.booking, action: p.action, reason: p.reason }),
  'sself.docView': async (p) => (await import('@/server/actions/doc-view')).docViewOpen(s(p.upload), p.call as never),
  // the address lookup of the forms (the site's /api/address and /api/address/place routes, the same adapter)
  'sself.address': async (p) => { const m = await (await import('@/integrations/maps')).maps(); return m.suggest ? m.suggest(s(p.q).slice(0, 120), s(p.s), { anywhere: true }) : { items: await m.autocomplete(s(p.q).slice(0, 120), s(p.s), { anywhere: true }), limited: false }; },
  'sself.addressPlace': async (p) => (await (await import('@/integrations/maps')).maps()).place(s(p.id), s(p.s)),
  // the signing steps (EsignFlow) and the portal package's Sign button (PackageSignForm on /staff/sign)
  'sself.esignStart': async (p) => (await import('@/server/actions/esign')).esignStart(p.ctx as never),
  'sself.esignSaved': async (p) => (await import('@/server/actions/esign')).esignSaved(p.ctx as never, s(p.session)),
  'sself.esignSendCode': async (p) => (await import('@/server/actions/esign')).esignSendCode(p.ctx as never, s(p.session), p.channel as never),
  'sself.esignCheckCode': async (p) => (await import('@/server/actions/esign')).esignCheckCode(p.ctx as never, s(p.session), s(p.code)),
  'sself.esignStep': async (p) => (await import('@/server/actions/esign')).esignStep(p.ctx as never, s(p.session), p.step as never),
  'sself.esignUseSaved': async (p) => (await import('@/server/actions/esign')).esignUseSaved(p.ctx as never, s(p.session), p.part as never),
  'sself.esignSetMobile': async (p) => (await import('@/server/actions/esign')).esignSetMobile(p.ctx as never, s(p.session), s(p.phone)),
  // the page bound the package (which requests, their sha, the portal): only that signed spec is accepted (screen.ts)
  'sself.signPortalPackage': async (p) => {
    const args = (await import('../screen')).boundArgs(p.action as never, 'signPortalPackage');
    if (!args?.[0]) return { ok: false, message: 'This signing link has changed. Pull down to load the page again.' };
    return (await import('@/server/actions/signing')).signPortalPackage(args[0] as never, p.input as never);
  }
};
