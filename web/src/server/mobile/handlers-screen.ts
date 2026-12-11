import 'server-only';
import type { SCREEN_ROUTES } from '@/features/mobile-api/routes-screen';
import type { Handler } from './routes';
import { fail, ok } from './reply';

// REQ-844 slice 3: the screen route. The page itself runs as the signed-in person (src/server/mobile/screen.ts); its
// own checks (vaPage, requireStaff, the database) decide what it shows.
export const SCREEN_HANDLERS: { [I in keyof typeof SCREEN_ROUTES]: Handler<I> } = {
  screen: async ({ query }) => {
    const path = query.get('path') ?? '';
    if (!/^\/(staff|staff-restore|admin|owner|investor|account|partners)(\/|\?|$)/.test(path) || path.length > 2000) return fail('not_found', 'No such page.', 404);
    return ok(await (await import('./screen')).screenOf(path));
  }
};
