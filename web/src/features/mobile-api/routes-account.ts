// REQ-844 slice 1: the mobile API routes for the renter's account pages and link pages. Handlers: web/src/server/mobile/handlers-account.ts.
import { arr, bag, bool, num, obj, oneOf, opt, str } from './shape.ts';
import { bare, get, photo, send } from './route-def.ts';
void [arr, bag, bool, num, obj, oneOf, opt, str, bare, get, photo, send];

export const ACCOUNT_ROUTES = {
} as const;

/** What each route of this file answers with. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface AccountResponses {}
