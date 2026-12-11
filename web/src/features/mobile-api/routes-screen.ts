// REQ-844 slice 3: a portal page (staff, Admin, owner, investor, account, partners) drawn natively from the page itself.
// Handler: web/src/server/mobile/handlers-screen.ts (runs the web page, src/server/mobile/screen.ts).
import { get } from './route-def.ts';
import type { ScreenDoc } from './screen.ts';

export const SCREEN_ROUTES = {
  // ?path=/staff/tolls?bucket=unmatched
  screen: get('/screen')
} as const;

export interface ScreenResponses { screen: ScreenDoc }
