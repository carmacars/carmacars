// REQ-844 slice 1: the site paths this screen group opens natively. path: the path without query, hash or a trailing
// slash; full: the path as linked (with ?query#hash); hash: after #. Answer the app screen's href, or null. No imports.
const BOOKING = /^\/account\/bookings\/([A-Za-z]{1,4}-[0-9A-Za-z]{1,12})(?:\/([a-z/-]+))?$/;
/** The booking's pages on the site, by the screen under /trip/[number] that draws each one. */
const SUBS: Record<string, string> = {
  offer: 'offer', cancel: 'cancel', change: 'change', tip: 'tip', 'accident-card': 'accident-card', review: 'review', rideshare: 'rideshare',
  walkthrough: 'walkthrough', 'condition-report': 'condition-report', 'check-in': 'check-in', 'addons/pay': 'addons-pay',
  // Sign and pay is one page on the site: its screen links to the signing screen
  checkout: 'pay', pay: 'pay', sign: 'sign', verify: 'verify', extend: 'extend',
  // the renter's own check-in at pickup and check-out at the return
  pickup: 'checkin', returned: 'checkout'
};

export function renterTarget(path: string, full: string, hash: string): string | null {
  if (path === '/account' || path === '/account/bookings') return '/trips';
  const m = BOOKING.exec(path);
  if (!m) return null;
  const n = m[1]!.toUpperCase();
  const sub = m[2];
  const ask = /[?&]ask=([a-z]+)/.exec(full)?.[1];
  // the panels after a payment or a change answered (?paid=1, ?changed=1, ?declined=1)
  const done = /[?&](paid|changed|declined)=1/.exec(full)?.[1];
  if (!sub) return hash === 'messages' || ask ? `/trip/${n}/chat${ask ? `?ask=${ask}` : ''}` : `/trip/${n}${done ? `?${done}=1` : ''}`;
  return SUBS[sub] ? `/trip/${n}/${SUBS[sub]}` : null;
}
