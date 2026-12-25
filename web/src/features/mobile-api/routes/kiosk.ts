// REQ-1306: the customer tablet in the app. A staff member starts it (kiosk.start gives the device's token); while it is on the
// app sends no session, so the customer's draft and request go with that token alone. Spread into ROUTES in ../contract.ts;
// the handlers are src/server/mobile/areas/kiosk.ts.
import { bag, num, obj, opt, str } from '../shape.ts';
import { bare, send } from '../route-def.ts';

const token = str({ min: 20, max: 1000, what: 'the tablet' });
const data = bag({ maxBytes: 60_000 });
const key = str({ re: /^[A-Za-z0-9-]{8,100}$/ });
export const KIOSK = {
  'kiosk.start': bare('POST', '/kiosk/start'),
  'kiosk.draft': send('POST', '/kiosk/draft', obj({ kiosk: token, data, step: num({ int: true, min: 1, max: 5 }), token: opt(str({ max: 200 })) }), 'public'),
  'kiosk.submit': send('POST', '/kiosk/submit', obj({ kiosk: token, data, requestKey: key, turnstile: opt(str({ max: 4000 })), draftId: opt(str({ re: /^[0-9a-f-]{36}$/i })) }), 'public')
};
export interface KioskResponses {
  'kiosk.start': { token: string };
  'kiosk.draft': { token: string | null; draftId: string };
  'kiosk.submit': { bookingNumber: string };
}
