import 'server-only';
import type { PAGES_ROUTES } from '@/features/mobile-api/routes-pages';
import type { Handler } from './routes';
import { fail, ok } from './reply';

// REQ-844 slice 1: handlers for public pages and SEO families (routes in src/features/mobile-api/routes-pages.ts). Each is a thin call to what
// the website already runs for the same page: a server action, a read of src/server, or an existing route.
export const PAGES_HANDLERS: { [I in keyof typeof PAGES_ROUTES]: Handler<I> } = {
  'content.path': async ({ query }) => {
    const path = (query.get('path') ?? '').split(/[?#]/)[0]!.replace(/\/+$/, '') || '/';
    if (!/^\/[a-z0-9/_.-]{0,300}$/i.test(path)) return fail('not_found', 'This page is not in the app.', 404);
    const doc = (await (await import('./content-seo-a')).seoPageA(path)) ?? (await (await import('./content-seo-b')).seoPageB(path));
    return doc ? ok(doc) : fail('not_found', 'This page is not in the app.', 404);
  },
  // ---- group A handlers
  // ---- end group A
  // ---- group B handlers
  // ---- end group B
};
