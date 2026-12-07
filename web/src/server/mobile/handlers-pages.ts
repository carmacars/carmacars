import 'server-only';
import type { PAGES_ROUTES } from '@/features/mobile-api/routes-pages';
import type { Handler } from './routes';

// REQ-844 slice 1: handlers for public pages and SEO families (routes in src/features/mobile-api/routes-pages.ts). Each is a thin call to what
// the website already runs for the same page: a server action, a read of src/server, or an existing route.
export const PAGES_HANDLERS: { [I in keyof typeof PAGES_ROUTES]: Handler<I> } = {
};
