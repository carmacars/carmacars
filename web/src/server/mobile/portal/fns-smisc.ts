import 'server-only';
import type { PortalFn } from './fns';

// REQ-844 slice 3: named portal buttons of this staff area (see ./fns.ts). One line each: the app's name, the website's action.
export const FNS: Record<string, PortalFn> = {
  'smisc.acceptCard': async (p) => (await import('@/server/actions/card-name')).acceptCardName(p.booking as never, p.reason as never),
  'smisc.saveChannel': async (p) => (await import('@/server/actions/notify-channel')).saveMyChannel(p.channel as never),
  'smisc.rewardsGame': async (p) => (await import('@/server/actions/rewards-game')).rewardsGamePlay(p.portal as never),
  // VisitorPulse reads the site's /api/pulse: the same route handler (its role check and its answer)
  'smisc.pulse': async () => (await (await import('@/app/api/pulse/route')).GET()).json()
};
