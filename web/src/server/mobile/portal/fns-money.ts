import 'server-only';
import type { PortalFn } from './fns';
import { formOf as form } from './form';

// REQ-842 slice 2: named portal buttons of this area (see ./fns.ts). One line each: the app's name, the website's action.
const offers = () => import('@/server/actions/offers');
const deposit = () => import('@/server/actions/deposit');
const cards = () => import('@/server/actions/card-tools');
const addons = () => import('@/server/actions/addons');

export const FNS: Record<string, PortalFn> = {
  'money.recordCoverPolicy': async (p) => (await import('@/server/actions/cover-policy')).recordCoverPolicy(String(p.booking), String(p.number ?? ''), String(p.path ?? '/')),
  'money.setCoverAutobuy': async (p) => (await import('@/server/actions/cover-policy')).setCoverAutobuy(p.enabled === true, Number(p.limit_cents)),
  'money.offersDo': async (p) => (await offers()).offersDo(p.action as never, p.p as never),
  'money.offersRead': async (p) => (await offers()).offersRead(p.what as never, p.p as never),
  'money.chargeSavedCard': async (p) => (await offers()).chargeSavedCard(p as never),
  'money.holdAction': async (p) => (await offers()).holdAction(p as never),
  'money.holdSavedCard': async (p) => (await offers()).holdSavedCard(p as never),
  'money.reauthorizeHold': async (p) => (await offers()).reauthorizeHold(p as never),
  'money.startCardRequest': async (p) => (await offers()).startCardRequest(p as never),
  'money.chargeExtensionCard': async (p) => (await offers()).chargeExtensionCard(p as never),
  'money.periodSendNow': async (p) => (await import('@/server/actions/supply')).periodSendNow(p.booking as never),
  'money.decideEtransfer': async (p) => (await import('@/server/actions/etransfer')).decideEtransfer(p as never),
  // the e-Transfer report: the website's FormData with the proof photo (./form.ts)
  'money.reportEtransfer': async (p) => (await import('@/server/actions/etransfer')).reportEtransfer(form(p)),
  'money.settleDeposit': async (p) => (await deposit()).settleDeposit(p.p as never, p.refresh as never),
  'money.keepWholeDeposit': async (p) => (await deposit()).keepWholeDeposit(p.p as never, p.refresh as never),
  'money.addDamageCharge': async (p) => (await deposit()).addDamageCharge(p.p as never, p.refresh as never),
  'money.staffAddonConfirm': async (p) => (await addons()).staffAddonConfirm(p.id as never, p.ok as never, p.note as never, p.refresh as never),
  'money.staffAddonRemove': async (p) => (await addons()).staffAddonRemove(p.id as never, p.reason as never, p.refresh as never),
  'money.staffDo': async (p) => (await import('@/server/actions/staff-tools')).staffDo(p.action as never, p.p as never),
  'money.lookupCardPayment': async (p) => (await cards()).lookupCardPayment(p as never),
  'money.linkCardPayment': async (p) => (await cards()).linkCardPayment(p as never),
  'money.recordCardPayment': async (p) => (await cards()).recordCardPayment(p as never),
  'money.allowOtherCard': async (p) => (await cards()).allowOtherCard(p as never),
  // cardPaymentsNow answers the state itself: put in the { ok, data } the app reads
  'money.cardState': async () => ({ ok: true, data: await (await import('@/server/actions/card-state')).cardPaymentsNow() })
};
