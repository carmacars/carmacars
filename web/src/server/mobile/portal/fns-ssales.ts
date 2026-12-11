import 'server-only';
import type { PortalFn } from './fns';

// REQ-844 slice 3: named portal buttons of this staff area (see ./fns.ts). One line each: the app's name, the website's action.
export const FNS: Record<string, PortalFn> = {
  'ssales.va': async (p) => (await import('@/server/actions/va')).vaAct(p.action as never, p.p as never),
  'ssales.inviteOwner': async (p) => (await import('@/server/actions/sales-owners')).salesInviteOwner(p as never),
  'ssales.askCommission': async (p) => (await import('@/server/actions/sales-owners')).salesAskCommission(p as never),
  'ssales.inviteSalesperson': async (p) => (await import('@/server/actions/team-invite')).inviteSalesperson(p as never),
  'ssales.listingStart': async (p) => (await import('@/server/actions/listing')).listingStart(p as never)
};
