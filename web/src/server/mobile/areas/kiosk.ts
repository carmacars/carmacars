import 'server-only';
import type { AreaHandlers } from '../routes';
import { rolesOf } from '@/server/door';
import { newKioskPass, readKioskPass } from '@/server/kiosk';
import { fail, me, ok } from '../util';

// REQ-1306: the app's customer tablet. Started by an Admin or office staff; the draft and the request are the website's own
// actions (server/actions/booking.ts), which with the token never read an account and mark the request as made in the shop.
const ended = () => fail('kiosk_ended', 'This tablet must be started again by our team.', 403);
export const KIOSK_H: AreaHandlers<'kiosk.start' | 'kiosk.draft' | 'kiosk.submit'> = {
  'kiosk.start': async (c) => {
    const u = me(c);
    const r = await rolesOf(u.id);
    if (!r.admin && !r.va) return fail('forbidden', 'Only our team can start the customer tablet.', 403);
    if (r.two_step_required && u.aal !== 'aal2') return fail('two_step', 'Finish two-step sign-in first.', 403);
    return ok({ token: await newKioskPass(u.id) });
  },
  'kiosk.draft': async ({ body }) => {
    if (!(await readKioskPass(body.kiosk))) return ended();
    const r = await (await import('@/server/actions/booking')).saveRequestDraft({ data: body.data as never, step: body.step, token: body.token ?? null, kiosk: body.kiosk });
    return r.ok ? ok({ token: r.data.token, draftId: r.data.draftId }) : r;
  },
  'kiosk.submit': async ({ body }) => {
    if (!(await readKioskPass(body.kiosk))) return ended();
    const r = await (await import('@/server/actions/booking')).submitBookingRequest({ data: body.data as never, requestKey: body.requestKey, token: body.turnstile ?? null, draftId: body.draftId ?? null, kiosk: body.kiosk });
    return r.ok ? ok({ bookingNumber: r.data.bookingNumber }) : r;
  }
};
