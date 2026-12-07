// REQ-844 slice 1: the mobile API routes for sign-up, passwords, two-step and the other entry pages. Handlers: web/src/server/mobile/handlers-auth.ts.
import { arr, bag, bool, num, obj, oneOf, opt, str } from './shape.ts';
import { bare, get, photo, send } from './route-def.ts';
void [arr, bag, bool, num, obj, oneOf, opt, str, bare, get, photo, send];

export const AUTH_ROUTES = {
} as const;

/** What each route of this file answers with. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface AuthResponses {}
